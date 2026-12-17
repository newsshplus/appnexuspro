import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { usePendingNfs } from "@/hooks/usePendingNfs";
import { useAuth } from "@/hooks/useAuth";
import { isSiteOrderWithSeller, fetchPedidosRefeitos } from "@/lib/auditApi";
import { saleValue, isCountableSale, isReturnSale } from "@/lib/salesRules";
import { useCachedData } from "@/hooks/useCachedData";
import { useSync } from "@/contexts/SyncContext";
import { format, startOfMonth, endOfMonth, startOfWeek, addDays, getDate, getDaysInMonth } from "date-fns";

import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useActivityLog } from "@/hooks/useActivityLog";
import { FileText, Download, Eye, Loader2, Printer, RefreshCw, Calculator, History, Target, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/hooks/use-toast";
import { getJsonCache, removeCacheKey, setCacheString, setJsonCache } from "@/lib/persistent-cache";
import { cn } from "@/lib/utils";
import SellerGoalWeeklyCards from "@/components/SellerGoalWeeklyCards";

const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const YEARS = Array.from({ length: new Date().getFullYear() + 4 - 2024 + 1 }, (_, i) => 2024 + i); // 2024 até 4 anos à frente

const fmt = (val: number) =>
  `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

interface SalesOrder {
  id: string;
  numero_pedido: string;
  data_pedido: string;
  vendedora: string;
  cliente: string;
  valor_total: number;
  valor_sem_frete: number;
  status: string;
  canal: string;
  categoria: string;
}

interface SellerGoal {
  vendedor: string;
  meta_valor: number;
  meta_semanal: number;
  bonus_semanal: number;
  canal: string;
}

interface SellerGoalHistory extends SellerGoal {
  mes: number;
  ano: number;
}

interface CommissionRate {
  vendedor: string;
  canal: string;
  percentual: number;
  pct_start: number;
  pct_media: number;
  pct_top: number;
  pct_bonus: number;
  /** Quando "valor", os campos pct_start/media/top/bonus são um valor fixo em R$, não um percentual */
  tier_mode?: "pct" | "valor";
  /** Attainment levels configured in Metas (defaults: 60/80/100/101) */
  thr_mode?: "pct" | "valor";
  thr_start?: number;
  thr_media?: number;
  thr_top?: number;
  thr_bonus?: number;
}

const DEFAULT_THR = { start: 60, media: 80, top: 100, bonus: 101 };

// ── Helpers de cálculo (usados em reportData e historyData) ──────────────────

function getWeeksInMonth(year: number, month: number /* 0-indexed */) {
  const monthStart = startOfMonth(new Date(year, month, 1));
  const monthEnd = endOfMonth(monthStart);
  const weeks: Array<{ start: string; end: string }> = [];
  let current = monthStart;
  while (current <= monthEnd) {
    const wkStart = startOfWeek(current, { weekStartsOn: 1 });
    const wkEnd = addDays(wkStart, 5); // Seg–Sáb
    const cs = wkStart < monthStart ? monthStart : wkStart;
    const ce = wkEnd > monthEnd ? monthEnd : wkEnd;
    if (cs <= ce) {
      const ss = format(cs, "yyyy-MM-dd");
      const es = format(ce, "yyyy-MM-dd");
      if (!weeks.some(w => w.start === ss)) weeks.push({ start: ss, end: es });
    }
    current = addDays(cs, 7);
  }
  return weeks;
}

/**
 * A venda só conta para o vendedor quando pertence a um canal de uma meta dele (categoria OU canal, sem acento/caixa).
 * Meta sem canal cobre tudo. O que não casa com nenhuma meta aparece como "fora de meta" e NÃO entra em faturado/líquido/% meta
 * (mesmo critério do Ranking e dos cards de desempenho).
 */
const normCh = (v: unknown) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const matchesAnyGoal = (goals: { canal?: string | null }[], row: any) =>
  goals.some(g => { const nc = normCh(g.canal); return !nc || normCh(row.categoria) === nc || normCh(row.canal) === nc; });

function dedupByKey<T extends { numero_pedido?: any; status?: any; valor_sem_frete?: any; valor_total?: any; cliente?: any; data_pedido?: any }>(arr: T[]): T[] {
  const seen = new Map<string, T>();
  for (const d of arr) {
    const nf = String(d.numero_pedido ?? "").trim();
    const val = saleValue(d);
    const key = nf && !nf.startsWith("SHEET-")
      ? `${d.status}|${nf}`
      : `${d.status}|${d.cliente ?? ""}|${val}|${d.data_pedido?.substring(0, 10) ?? ""}`;
    if (!seen.has(key)) seen.set(key, d);
  }
  return Array.from(seen.values());
}

/** Calcula o bônus semanal efetivamente ganho (semanas batidas × bonus_semanal por canal). */
function computeEarnedWeekBonus(
  vendedorGoals: SellerGoal[],
  faturadas: SalesOrder[],
  year: number,
  month: number // 0-indexed
): number {
  let total = 0;
  vendedorGoals.forEach(goal => {
    if (!goal.meta_semanal || !goal.bonus_semanal) return;
    const weeks = getWeeksInMonth(year, month);
    const nc = (goal.canal || "").trim().toLowerCase();
    const canalSales = nc
      ? faturadas.filter(s =>
          (s.categoria || "").trim().toLowerCase() === nc ||
          (s.canal || "").trim().toLowerCase() === nc
        )
      : faturadas;
    for (const week of weeks) {
      const weekReal = canalSales
        .filter(s => { const d = s.data_pedido?.substring(0, 10); return !!d && d >= week.start && d <= week.end; })
        .reduce((a, b) => a + saleValue(b), 0);
      if (weekReal >= goal.meta_semanal) total += goal.bonus_semanal;
    }
  });
  return total;
}

const thrOf = (comm: CommissionRate | undefined | null, key: "start" | "media" | "top" | "bonus") => {
  const raw = comm ? (comm as any)[`thr_${key}`] : undefined;
  const num = raw == null ? NaN : Number(raw);
  return Number.isFinite(num) && num > 0 ? num : DEFAULT_THR[key];
};

/** True when the seller reached the configured level (by % of goal or by R$) */
const hitLevel = (comm: CommissionRate | undefined | null, key: "start" | "media" | "top" | "bonus", pct: number, realizado: number) => {
  const level = thrOf(comm, key);
  return comm?.thr_mode === "valor" ? realizado >= level : pct >= level;
};

const RelatorioPagamentoPage = () => {
  const { filterSales, canSeeAll, allowedSellers } = useSalesFilter();
  const { logAction } = useActivityLog();
  const { startSync, updateProgress, endSync } = useSync();
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth());
  const [allData, setAllData] = useState<SalesOrder[]>([]);
  const [goals, setGoals] = useState<SellerGoal[]>([]);
  const [commissions, setCommissions] = useState<CommissionRate[]>([]);
  const [semValoresVendas, setSemValoresVendas] = useState(false); // impressão para o CEO só com metas (valores de vendas zerados)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewPages, setPreviewPages] = useState<string[]>([]);

  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [previewUrl]);

  const fetchPaymentData = useCallback(async () => {
    const month = selectedMonth + 1;
    const rows: SalesOrder[] = [];
    let from = 0;
    let bc = 0;
    while (true) {
      const { data, error } = await supabase.from("sales_orders").select("*").order("id", { ascending: true }).range(from, from + 999);
      if (error) throw error;
      if (!data || data.length === 0) break;
      rows.push(...(data as SalesOrder[]));
      from += 1000;
      bc++;
      if (typeof updateProgress === "function") updateProgress(Math.min(80, bc * 20), rows.length);
      if (data.length < 1000) break;
    }
    const [goalsRes, commRes] = await Promise.all([
      supabase.from("seller_goals").select("vendedor, meta_valor, meta_semanal, bonus_semanal, canal").eq("mes", month).eq("ano", selectedYear),
      supabase.from("commission_rates").select("vendedor, canal, percentual, pct_start, pct_media, pct_top, pct_bonus, tier_mode, thr_mode, thr_start, thr_media, thr_top, thr_bonus"),
    ]);
    const nextAllData = filterSales(rows);
    const allGoals = (goalsRes.data as SellerGoal[]) || [];
    const allComm = (commRes.data as CommissionRate[]) || [];
    const allowed = new Set((allowedSellers || []).map(s => s.trim().toLowerCase()));
    const nextGoals = canSeeAll ? allGoals : allGoals.filter(g => allowed.has((g.vendedor || "").trim().toLowerCase()));
    const nextCommissions = canSeeAll ? allComm : allComm.filter(c => allowed.has((c.vendedor || "").trim().toLowerCase()));

    return { allData: nextAllData, goals: nextGoals, commissions: nextCommissions };
  }, [selectedMonth, selectedYear, canSeeAll, allowedSellers, filterSales, updateProgress]);

  const { data: cachedPayment, refresh: forceRefresh } = useCachedData<{
    allData: SalesOrder[];
    goals: SellerGoal[];
    commissions: CommissionRate[];
  }>(
    `payment_v5_${selectedYear}_${selectedMonth}`,
    fetchPaymentData,
    {
      onSuccess: (data) => {
        setAllData(data.allData);
        setGoals(data.goals);
        setCommissions(data.commissions);
      }
    }
  );

  useEffect(() => {
    if (cachedPayment) {
      setAllData(cachedPayment.allData);
      setGoals(cachedPayment.goals);
      setCommissions(cachedPayment.commissions);
    }
  }, [cachedPayment]);

  const loadData = useCallback(async (force = false) => {
    if (force) forceRefresh();
  }, [forceRefresh]);

  useEffect(() => { void loadData(false); }, [loadData]);

  // Metas de todos os meses (para a aba de Histórico de Referência), independente do filtro atual de mês/ano.
  const fetchGoalsHistory = useCallback(async () => {
    const { data } = await supabase.from("seller_goals").select("vendedor, meta_valor, meta_semanal, bonus_semanal, canal, mes, ano");
    const allGoals = (data as SellerGoalHistory[]) || [];
    const allowed = new Set((allowedSellers || []).map(s => s.trim().toLowerCase()));
    return canSeeAll ? allGoals : allGoals.filter(g => allowed.has((g.vendedor || "").trim().toLowerCase()));
  }, [canSeeAll, allowedSellers]);

  const [goalsHistory, setGoalsHistory] = useState<SellerGoalHistory[]>([]);
  const { data: cachedGoalsHistory, refresh: refreshGoalsHistory } = useCachedData<SellerGoalHistory[]>(
    "payment_goals_history_v1",
    fetchGoalsHistory,
    { onSuccess: (data) => setGoalsHistory(data) }
  );
  useEffect(() => {
    if (cachedGoalsHistory) setGoalsHistory(cachedGoalsHistory);
  }, [cachedGoalsHistory]);

  // Log every time user loads/changes the report period
  useEffect(() => {
    logAction("page_access", `Consultou Pagamento — ${MONTHS[selectedMonth]}/${selectedYear}`, "/pagamento");
  }, [selectedMonth, selectedYear, logAction]);  

  const dateFrom = useMemo(() => format(new Date(selectedYear, selectedMonth, 1), "yyyy-MM-dd"), [selectedYear, selectedMonth]);
  const dateTo = useMemo(() => format(endOfMonth(new Date(selectedYear, selectedMonth, 1)), "yyyy-MM-dd"), [selectedYear, selectedMonth]);

  const monthData = useMemo(() =>
    allData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      return date && date >= dateFrom && date <= dateTo && d.categoria !== "Interna";
    }),
  [allData, dateFrom, dateTo]);

  // NFs que exigem validação do administrador e ainda não foram validadas (mesma regra de todo o sistema, com a plataforma
  // real do Magento): entram na linha "atual" e saem da linha "sem pendentes".
  const pendingNfs = usePendingNfs(monthData);

  // Build report per seller
  const reportData = useMemo(() => {
    const vendedores = [...new Set(goals.map(g => g.vendedor))];
    const daysInMonth = getDaysInMonth(new Date(selectedYear, selectedMonth));
    
    return vendedores.map(vendedor => {
      const vendedorGoals = goals.filter(g => g.vendedor === vendedor);
      const vendedorSales = monthData.filter(d => d.vendedora === vendedor);
      const vendedorComms = commissions.filter(c => c.vendedor === vendedor);

      // Sales by status
      const faturadasAll = vendedorSales.filter(d => isCountableSale(d));
      const faturadas = faturadasAll.filter(d => matchesAnyGoal(vendedorGoals, d));
      const foraMetaValor = faturadasAll.filter(d => !matchesAnyGoal(vendedorGoals, d)).reduce((a, b) => a + saleValue(b), 0);
      const devolvidas = dedupByKey(vendedorSales.filter(d => isReturnSale(d))).filter(d => matchesAnyGoal(vendedorGoals, d));

      const totalDevolvido = devolvidas.reduce((a, b) => a + saleValue(b), 0);
      const totalMeta = vendedorGoals.reduce((a, b) => a + (b.meta_valor || 0), 0);

      // Calcula faturado/líquido/meta/comissão para um conjunto de faturadas. Rodado duas vezes:
      // com tudo (atual) e sem as NFs que ainda aguardam validação do administrador.
      const calc = (fats: typeof faturadas) => {
        const totalFaturado = fats.reduce((a, b) => a + saleValue(b), 0);
        // Meta e faixa: pelo faturado válido (devolução não tira o vendedor da meta). A devolução abate o VALOR da comissão (por canal).
        const totalLiquido = totalFaturado;
        const pctAtingido = totalMeta > 0 ? (totalLiquido / totalMeta) * 100 : 0;
        const bonusSemanas = computeEarnedWeekBonus(vendedorGoals, fats, selectedYear, selectedMonth);

        // Comissão calculada POR CANAL: cada canal tem sua própria meta e faixa.
        // O percentual de atingimento usado no hitLevel é o do canal específico,
        // não a soma de todos os canais, para evitar que canais com meta baixa
        // "puxem" a faixa de comissão de canais com meta alta.
        let comissaoValor = 0;
        const faixas: string[] = [];
        vendedorComms.forEach(c => {
          const canalSales = fats.filter(s => s.canal === c.canal || s.categoria === c.canal);
          const canalLiq = canalSales.reduce((a, b) => a + saleValue(b), 0);
          const canalDevValor = devolvidas.filter(s => s.canal === c.canal || s.categoria === c.canal).reduce((a, b) => a + saleValue(b), 0);
          const canalBase = Math.max(0, canalLiq - canalDevValor); // base da comissão = faturado − devolvido do canal

          const canalGoal = vendedorGoals.find(g => g.canal === c.canal);
          const canalMeta = canalGoal?.meta_valor || 0;
          const canalPct = canalMeta > 0 ? (canalLiq / canalMeta) * 100 : pctAtingido;

          let rate = c.percentual || 0;
          let tierHit = false;
          let faixa = "";
          if (hitLevel(c, "bonus", canalPct, canalLiq)) { rate = c.pct_bonus; tierHit = true; faixa = "Bônus"; }
          else if (hitLevel(c, "top", canalPct, canalLiq)) { rate = c.pct_top; tierHit = true; faixa = "Top"; }
          else if (hitLevel(c, "media", canalPct, canalLiq)) { rate = c.pct_media; tierHit = true; faixa = "Média"; }
          else if (hitLevel(c, "start", canalPct, canalLiq)) { rate = c.pct_start; tierHit = true; faixa = "Start"; }
          faixas.push(`${c.canal || "Geral"}: ${tierHit ? faixa : "sem faixa"}`);

          // Só aplica comissão se alguma faixa foi atingida (tierHit).
          // Quando tier_mode === "valor", pct_* guarda valor fixo em R$.
          if (tierHit) {
            comissaoValor += c.tier_mode === "valor" ? rate : canalBase * (rate / 100);
          }
        });
        return { totalFaturado, totalLiquido, pctAtingido, bonusSemanas, comissaoValor, totalReceber: comissaoValor + bonusSemanas, faixas };
      };

      const atual = calc(faturadas);
      // NFs faturadas pendentes de validação deste vendedor
      const pendRows = faturadas.filter(d => pendingNfs.has(String(d.numero_pedido ?? "").trim()));
      const semPend = pendRows.length > 0
        ? calc(faturadas.filter(d => !pendingNfs.has(String(d.numero_pedido ?? "").trim())))
        : atual;
      const pendentesValor = pendRows.reduce((a, b) => a + saleValue(b), 0);
      const pendentesNfs = [...new Set(pendRows.map(d => String(d.numero_pedido ?? "").trim()))];
      // Detalhe por NF pendente (para o relatório impresso): data, cliente, canal e valor.
      const pendentesDetalhe = pendentesNfs.map(nf => {
        const rs = pendRows.filter(d => String(d.numero_pedido ?? "").trim() === nf);
        return { nf, data: String(rs[0]?.data_pedido ?? "").slice(0, 10), cliente: String((rs[0] as any)?.cliente ?? ""), canal: String(rs[0]?.categoria || rs[0]?.canal || ""), valor: rs.reduce((a, b) => a + saleValue(b), 0) };
      });

      // NFs devolvidas (uma linha por NF): aparecem no relatório e abatem a comissão.
      const devolvidasDetalhe = devolvidas.map(d => ({
        nf: String(d.numero_pedido ?? "").trim() || "sem NF", data: String(d.data_pedido ?? "").slice(0, 10), cliente: String((d as any).cliente ?? ""),
        canal: String(d.categoria || d.canal || ""), status: String(d.status ?? "Devolvida"), valor: saleValue(d),
      }));

      return {
        vendedor,
        totalFaturado: atual.totalFaturado,
        totalDevolvido,
        totalLiquido: atual.totalLiquido,
        totalMeta,
        pctAtingido: atual.pctAtingido,
        comissaoValor: atual.comissaoValor,
        bonusSemanas: atual.bonusSemanas,
        totalReceber: atual.totalReceber,
        faixas: atual.faixas,
        semPend,
        pendentesValor,
        pendentesNfs,
        foraMetaValor,
        pendentesDetalhe,
        devolvidasDetalhe,
      };
    }).sort((a, b) => b.totalLiquido - a.totalLiquido);
  }, [goals, monthData, commissions, selectedYear, selectedMonth, pendingNfs]);

  // Histórico de referência: totais por mês/ano em que existam metas cadastradas.
  const historyData = useMemo(() => {
    const monthsSet = new Set(goalsHistory.map(g => `${g.ano}-${g.mes}`));
    const monthKeys = Array.from(monthsSet).sort((a, b) => {
      const [ya, ma] = a.split("-");
      const [yb, mb] = b.split("-");
      return (Number(yb) - Number(ya)) || (Number(mb) - Number(ma));
    });

    return monthKeys.map(mkey => {
      const [anoStr, mesStr] = mkey.split("-");
      const ano = Number(anoStr);
      const mes = Number(mesStr);

      const hDateFrom = format(new Date(ano, mes - 1, 1), "yyyy-MM-dd");
      const hDateTo = format(endOfMonth(new Date(ano, mes - 1, 1)), "yyyy-MM-dd");

      const mData = allData.filter(d => {
        const date = d.data_pedido?.substring(0, 10);
        return date && date >= hDateFrom && date <= hDateTo && d.categoria !== "Interna";
      });

      const mGoals = goalsHistory.filter(g => g.ano === ano && g.mes === mes);
      const vendedores = [...new Set(mGoals.map(g => g.vendedor))];

      let faturadoTotal = 0;
      let liquidoTotal = 0;
      let metaTotal = 0;
      let comissaoTotal = 0;

      vendedores.forEach(vendedor => {
        const vendedorGoals = mGoals.filter(g => g.vendedor === vendedor);
        const vendedorSales = mData.filter(d => d.vendedora === vendedor);
        const vendedorComms = commissions.filter(c => c.vendedor === vendedor);

        const faturadas = vendedorSales.filter(d => isCountableSale(d) && matchesAnyGoal(vendedorGoals, d));
        const devolvidas = dedupByKey(vendedorSales.filter(d => isReturnSale(d))).filter(d => matchesAnyGoal(vendedorGoals, d));

        const totalFaturado = faturadas.reduce((a, b) => a + saleValue(b), 0);
        const totalDevolvido = devolvidas.reduce((a, b) => a + saleValue(b), 0);
        const totalLiquido = totalFaturado; // realizado = faturado válido; devolução NÃO abate da meta nem da comissão (regra da diretoria)
        const tMeta = vendedorGoals.reduce((a, b) => a + (b.meta_valor || 0), 0);
        const pctAtingido = tMeta > 0 ? (totalLiquido / tMeta) * 100 : 0;

        let comissaoValor = 0;
        vendedorComms.forEach(c => {
          const canalSales = faturadas.filter(s => s.canal === c.canal || s.categoria === c.canal);
          const canalLiq = canalSales.reduce((a, b) => a + saleValue(b), 0);

          const canalBase = Math.max(0, canalLiq - devolvidas.filter(s => s.canal === c.canal || s.categoria === c.canal).reduce((x, y) => x + saleValue(y), 0));
          const canalGoal = vendedorGoals.find(g => g.canal === c.canal);
          const canalMeta = canalGoal?.meta_valor || 0;
          const canalPct = canalMeta > 0 ? (canalLiq / canalMeta) * 100 : pctAtingido;

          let rate = c.percentual || 0;
          let tierHit = false;
          if (hitLevel(c, "bonus", canalPct, canalLiq)) { rate = c.pct_bonus; tierHit = true; }
          else if (hitLevel(c, "top", canalPct, canalLiq)) { rate = c.pct_top; tierHit = true; }
          else if (hitLevel(c, "media", canalPct, canalLiq)) { rate = c.pct_media; tierHit = true; }
          else if (hitLevel(c, "start", canalPct, canalLiq)) { rate = c.pct_start; tierHit = true; }

          if (tierHit) {
            comissaoValor += c.tier_mode === "valor" ? rate : canalBase * (rate / 100);
          }
        });

        const bonusSemanas = computeEarnedWeekBonus(vendedorGoals, faturadas, ano, mes - 1);

        faturadoTotal += totalFaturado;
        liquidoTotal += totalLiquido;
        metaTotal += tMeta;
        comissaoTotal += (comissaoValor + bonusSemanas);
      });

      return {
        id: mkey,
        mes, ano,
        mesNome: MONTHS[mes - 1] ?? `Mês ${mes}`,
        faturadoTotal,
        liquidoTotal,
        metaTotal,
        comissaoTotal,
        pctAtingido: metaTotal > 0 ? (liquidoTotal / metaTotal) * 100 : 0,
      };
    });
  }, [allData, goalsHistory, commissions]);

  const handleDownloadPdf = () => {
    toast({ title: "Iniciando download do PDF..." });
  };

  const handlePrintPreview = () => {
    window.print();
  };

  const closePreview = () => {
    setPreviewUrl(null);
    setPreviewPages([]);
  };

  const handlePrintCEOApproval = () => {
    // Opção "sem valores de vendas": o CEO recebe só as metas; tudo que é vendido/pago sai zerado.
    const zero = semValoresVendas;
    const fv = (n: number) => fmt(zero ? 0 : n); // valor de venda/pagamento (zerado quando a opção está ligada); metas usam fmt
    const pf = (n: number) => (zero ? 0 : n).toFixed(1);
    const mes = MONTHS[selectedMonth];
    const ano = selectedYear;
    const totalComissao = reportData.reduce((s, r) => s + r.comissaoValor, 0);
    const totalBonus = reportData.reduce((s, r) => s + r.bonusSemanas, 0);
    const totalGeral = reportData.reduce((s, r) => s + r.totalReceber, 0);
    const totalPend = reportData.reduce((s, r) => s + r.pendentesValor, 0);
    const totalSemPend = reportData.reduce((s, r) => s + r.semPend.totalReceber, 0);
    const geradoEm = format(new Date(), "dd/MM/yyyy 'às' HH:mm");

    const rows = reportData.map(r => `
      <tr>
        <td>${r.vendedor}</td>
        <td style="text-align:right">${fv(r.totalFaturado)}</td>
        <td style="text-align:right;color:#dc2626">${fv(r.totalDevolvido)}</td>
        <td style="text-align:right;font-weight:600">${fv(r.totalLiquido)}</td>
        <td style="text-align:right">${fmt(r.totalMeta)}</td>
        <td style="text-align:right;font-weight:700">${pf(r.pctAtingido)}%</td>
        <td style="text-align:right">${fv(r.comissaoValor)}</td>
        <td style="text-align:right">${fv(r.bonusSemanas)}</td>
        <td style="text-align:right;font-weight:700;color:#1d4ed8">${fv(r.totalReceber)}</td>
        <td style="text-align:right;color:#6b7280">${zero || r.foraMetaValor <= 0 ? "—" : fv(r.foraMetaValor)}</td>
        <td style="text-align:right;color:#b45309">${zero ? "—" : (r.pendentesValor > 0 ? fv(r.pendentesValor) + " (" + r.pendentesNfs.length + " NF)" : "—")}</td>
        <td style="text-align:right;font-weight:600">${fv(r.semPend.totalLiquido)}</td>
        <td style="text-align:right;font-weight:700">${pf(r.semPend.pctAtingido)}% ${zero ? "" : (r.semPend.pctAtingido >= 100 ? "✔ bate" : "✖ não bate")}</td>
        <td style="text-align:right;font-weight:700;color:#b45309">${fv(r.semPend.totalReceber)}</td>
      </tr>`).join("");

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>Comissões ${mes}/${ano} — Aprovação CEO</title>
    <style>
      body{font-family:Arial,sans-serif;font-size:11px;color:#111;margin:20px}
      h1{font-size:16px;margin:0}h2{font-size:12px;color:#555;margin:4px 0 0}
      .header{border-bottom:2px solid #1d4ed8;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end}
      .badge{background:#1d4ed8;color:#fff;padding:4px 10px;border-radius:4px;font-size:12px;font-weight:700}
      table{width:100%;border-collapse:collapse;margin-bottom:16px}
      th{background:#f1f5f9;border:1px solid #cbd5e1;padding:6px 8px;text-align:left;font-size:10px;text-transform:uppercase}
      td{border:1px solid #e2e8f0;padding:6px 8px;font-size:11px}
      tr:nth-child(even) td{background:#f8fafc}
      .total-row td{background:#1d4ed8!important;color:#fff;font-weight:700;border-color:#1e40af}
      .summary{display:flex;gap:20px;margin-bottom:20px}
      .summary-box{border:1px solid #e2e8f0;border-radius:6px;padding:10px 16px;min-width:140px}
      .summary-box .label{font-size:9px;text-transform:uppercase;color:#6b7280}
      .summary-box .value{font-size:15px;font-weight:700;color:#1d4ed8}
      .vend{border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;margin-bottom:8px;page-break-inside:avoid;font-size:11px}
      .vend-h{display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px}
      .cols{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      .col{background:#f8fafc;border-radius:4px;padding:6px 8px;line-height:1.5}
      .col.warn{background:#fffbeb;border:1px solid #f59e0b}
      .col-t{font-size:9px;font-weight:700;text-transform:uppercase;color:#555}
      table.mini{margin:6px 0 0}table.mini th,table.mini td{font-size:10px;padding:3px 6px}
      .approval{border:2px solid #111;border-radius:6px;padding:20px;margin-top:20px}
      .approval h3{font-size:12px;text-transform:uppercase;margin:0 0 16px;letter-spacing:1px}
      .sig-grid{display:grid;grid-template-columns:1fr 1fr;gap:30px}
      .sig-line{border-bottom:1px solid #111;padding-bottom:4px;margin-bottom:4px}
      .sig-label{font-size:9px;color:#555}
      .footer{margin-top:24px;font-size:9px;color:#9ca3af;text-align:right}
      @media print{body{margin:10mm}}
    </style></head><body>
    <div class="header">
      <div><h1>Relatório de Comissões — ${mes} / ${ano}</h1><h2>Para aprovação e assinatura da diretoria</h2></div>
      <div class="badge">${zero ? "SOMENTE METAS" : "CONFIDENCIAL"}</div>
    </div>
    <div class="summary">
      <div class="summary-box"><div class="label">Vendedores</div><div class="value">${reportData.length}</div></div>
      <div class="summary-box"><div class="label">Total Comissões</div><div class="value">${fv(totalComissao)}</div></div>
      <div class="summary-box"><div class="label">Total Bônus Semanais</div><div class="value">${fv(totalBonus)}</div></div>
      <div class="summary-box"><div class="label" style="color:#1d4ed8">TOTAL A PAGAR (atual)</div><div class="value" style="font-size:18px">${fv(totalGeral)}</div></div>
      <div class="summary-box"><div class="label" style="color:#b45309">TOTAL A PAGAR sem pendentes</div><div class="value" style="font-size:18px;color:#b45309">${fv(totalSemPend)}</div></div>
      <div class="summary-box"><div class="label" style="color:#b45309">Em vendas pendentes de validação</div><div class="value" style="color:#b45309">${fv(totalPend)}</div></div>
    </div>
    <table>
      <thead><tr>
        <th>Vendedor</th><th style="text-align:right">Faturado</th><th style="text-align:right">Devolvido</th>
        <th style="text-align:right">Realizado</th><th style="text-align:right">Meta</th>
        <th style="text-align:right">% Meta</th><th style="text-align:right">Comissão</th>
        <th style="text-align:right">Bônus Sem.</th><th style="text-align:right">TOTAL</th>
        <th style="text-align:right;color:#6b7280">Fora de meta (não conta)</th><th style="text-align:right;color:#b45309">Pendente validação</th><th style="text-align:right;color:#b45309">Realizado s/ pend.</th>
        <th style="text-align:right;color:#b45309">% Meta s/ pend.</th><th style="text-align:right;color:#b45309">TOTAL s/ pend.</th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr class="total-row">
        <td>TOTAL GERAL</td><td></td><td></td><td></td><td></td><td></td>
        <td style="text-align:right">${fv(totalComissao)}</td>
        <td style="text-align:right">${fv(totalBonus)}</td>
        <td style="text-align:right">${fv(totalGeral)}</td>
        <td></td><td style="text-align:right">${fv(totalPend)}</td><td></td><td></td>
        <td style="text-align:right">${fv(totalSemPend)}</td>
      </tr></tfoot>
    </table>
    ${zero ? "" : (() => {
      const blocos = reportData.map(r => {
        const mudaFaixa = r.pendentesNfs.length > 0 && r.faixas.join("|") !== r.semPend.faixas.join("|");
        const pend = r.pendentesDetalhe.length > 0
          ? `<table class="mini"><thead><tr><th>NF</th><th>Data</th><th>Cliente</th><th>Canal</th><th style="text-align:right">Valor</th></tr></thead><tbody>${r.pendentesDetalhe.map(n => `<tr><td>${n.nf}</td><td>${n.data.split("-").reverse().join("/")}</td><td>${n.cliente}</td><td>${n.canal}</td><td style="text-align:right">${fv(n.valor)}</td></tr>`).join("")}</tbody></table>`
          : `<div style="color:#16a34a;font-weight:600;margin-top:4px">Sem NFs pendentes de validação.</div>`;
        return `<div class="vend"><div class="vend-h"><b>${r.vendedor}</b><span>${r.pendentesNfs.length > 0 ? r.pendentesNfs.length + " NF(s) pendente(s): " + fv(r.pendentesValor) : "Sem pendentes"}</span></div>
          <div class="cols">
            <div class="col"><div class="col-t">ATUAL (com pendentes)</div>
              <div>Realizado <b>${fv(r.totalLiquido)}</b> · Meta ${fmt(r.totalMeta)} · <b>${pf(r.pctAtingido)}%</b></div>
              <div><b style="color:${r.pctAtingido >= 100 ? "#16a34a" : "#dc2626"}">${r.pctAtingido >= 100 ? "Bate a meta" : "Não bate a meta"}</b> · ${r.faixas.join(" · ") || "sem faixa"}</div>
              <div>Comissão ${fv(r.comissaoValor)} + bônus ${fv(r.bonusSemanas)} = <b>${fv(r.totalReceber)}</b></div></div>
            <div class="col warn"><div class="col-t">SEM PENDENTES</div>
              <div>Realizado <b>${fv(r.semPend.totalLiquido)}</b> · Meta ${fmt(r.totalMeta)} · <b>${pf(r.semPend.pctAtingido)}%</b></div>
              <div><b style="color:${r.semPend.pctAtingido >= 100 ? "#16a34a" : "#dc2626"}">${r.semPend.pctAtingido >= 100 ? "Bate a meta" : "Não bate a meta"}</b> · ${r.semPend.faixas.join(" · ") || "sem faixa"}</div>
              <div>Comissão ${fv(r.semPend.comissaoValor)} + bônus ${fv(r.semPend.bonusSemanas)} = <b>${fv(r.semPend.totalReceber)}</b></div></div>
          </div>
          ${mudaFaixa ? `<div style="color:#dc2626;font-weight:700;margin-top:4px">⚠ A comissão depende da validação das NFs pendentes.</div>` : ""}
          ${r.foraMetaValor > 0 ? `<div style="color:#6b7280;margin-top:4px">Faturado fora de meta (não entra no cálculo): ${fv(r.foraMetaValor)}</div>` : ""}
          ${r.devolvidasDetalhe.length > 0 ? `<div style="margin-top:6px;color:#b91c1c;font-weight:700">Devoluções abatidas da comissão: ${fv(r.totalDevolvido)} em ${r.devolvidasDetalhe.length} NF(s)</div>
            <table class="mini"><thead><tr><th>NF devolvida</th><th>Data</th><th>Cliente</th><th>Canal</th><th>Status</th><th style="text-align:right">Valor</th></tr></thead><tbody>${r.devolvidasDetalhe.map(n => `<tr><td>${n.nf}</td><td>${n.data.split("-").reverse().join("/")}</td><td>${n.cliente}</td><td>${n.canal}</td><td>${n.status}</td><td style="text-align:right">${fv(n.valor)}</td></tr>`).join("")}</tbody></table>` : ""}
          ${pend}</div>`;
      }).join("");
      return `<h3 style="font-size:12px;text-transform:uppercase;margin:16px 0 8px;letter-spacing:1px">Detalhe por vendedor — atual × sem pendentes de validação</h3>
        <p style="font-size:10px;color:#555;margin:0 0 8px">A meta e a faixa de comissão usam o faturado; as devoluções são abatidas do valor da comissão. "Atual" soma todas as NFs faturadas; "Sem pendentes" desconta as NFs de Site/Tele Vendas do Magento em nome de vendedor (e refeitas após cancelamento) ainda não validadas pelo administrador.</p>${blocos}`;
    })()}
    <div class="approval">
      <h3>Aprovação — Diretoria / CEO</h3>
      <p style="font-size:11px;margin:0 0 20px">Pelo presente, declaro que revisei e aprovo o pagamento das comissões e bônus acima listados,
      referentes ao período de <strong>${mes} / ${ano}</strong>.</p>
      <div class="sig-grid">
        <div>
          <div class="sig-line">&nbsp;</div>
          <div class="sig-label">Assinatura — CEO / Diretor</div>
        </div>
        <div>
          <div class="sig-line">&nbsp;</div>
          <div class="sig-label">Data de Aprovação: _____ / _____ / _________</div>
        </div>
        <div style="margin-top:24px">
          <div class="sig-line">&nbsp;</div>
          <div class="sig-label">Assinatura — Financeiro / Responsável pelo Pagamento</div>
        </div>
        <div style="margin-top:24px">
          <div class="sig-line">&nbsp;</div>
          <div class="sig-label">Carimbo / CNPJ da Empresa</div>
        </div>
      </div>
    </div>
    <div class="footer">Gerado em: ${geradoEm} — Sistema NEXUS</div>
    <script>window.onload=()=>{window.print()}</script>
    </body></html>`;

    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  };

  const handlePrintMetasAprovadas = () => {
    const mes = MONTHS[selectedMonth];
    const ano = selectedYear;
    const geradoEm = format(new Date(), "dd/MM/yyyy 'às' HH:mm");
    const fmtTier = (val: number | undefined, comm: CommissionRate) =>
      !val ? "—" : comm.tier_mode === "valor" ? fmt(val) : `${val}%`;
    const fmtLevel = (comm: CommissionRate, key: "start"|"media"|"top"|"bonus") => {
      const lvl = thrOf(comm, key);
      return comm.thr_mode === "valor" ? fmt(lvl) : `${lvl}%`;
    };

    const vendedores = [...new Set(goals.map(g => g.vendedor))];
    const rows = vendedores.flatMap(v => {
      const vGoals = goals.filter(g => g.vendedor === v);
      return vGoals.map(g => {
        const comm = commissions.find(c => c.vendedor === v && (c.canal || "").toLowerCase() === (g.canal || "").toLowerCase());
        return `<tr>
          <td>${v}</td>
          <td>${g.canal || "Geral"}</td>
          <td style="text-align:right;font-weight:600">${fmt(g.meta_valor || 0)}</td>
          <td style="text-align:right">${g.meta_semanal > 0 ? fmt(g.meta_semanal) : "—"}</td>
          <td style="text-align:right">${g.bonus_semanal > 0 ? fmt(g.bonus_semanal) : "—"}</td>
          <td style="text-align:center">${comm ? fmtTier(comm.pct_start, comm) : "—"}</td>
          <td style="text-align:center">${comm ? fmtTier(comm.pct_media, comm) : "—"}</td>
          <td style="text-align:center">${comm ? fmtTier(comm.pct_top, comm) : "—"}</td>
          <td style="text-align:center">${comm ? fmtTier(comm.pct_bonus, comm) : "—"}</td>
          <td style="text-align:center;font-size:9px;color:#6b7280">${comm ? `${fmtLevel(comm,"start")} / ${fmtLevel(comm,"media")} / ${fmtLevel(comm,"top")} / ${fmtLevel(comm,"bonus")}` : "—"}</td>
        </tr>`;
      });
    }).join("");

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>Metas Aprovadas ${mes}/${ano}</title>
    <style>
      body{font-family:Arial,sans-serif;font-size:11px;color:#111;margin:20px}
      h1{font-size:16px;margin:0}h2{font-size:12px;color:#555;margin:4px 0 0}
      .header{border-bottom:2px solid #16a34a;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end}
      .badge{background:#16a34a;color:#fff;padding:4px 10px;border-radius:4px;font-size:12px;font-weight:700}
      table{width:100%;border-collapse:collapse;margin-bottom:16px}
      th{background:#f0fdf4;border:1px solid #bbf7d0;padding:6px 8px;text-align:left;font-size:9px;text-transform:uppercase;color:#166534}
      td{border:1px solid #e2e8f0;padding:6px 8px;font-size:11px}
      tr:nth-child(even) td{background:#f8fafc}
      .note{border:1px solid #bbf7d0;background:#f0fdf4;border-radius:6px;padding:12px 16px;margin-bottom:16px;font-size:11px;color:#166534}
      .approval{border:2px solid #111;border-radius:6px;padding:20px;margin-top:20px}
      .sig-grid{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:16px}
      .sig-line{border-bottom:1px solid #111;padding-bottom:4px;margin-bottom:4px}
      .sig-label{font-size:9px;color:#555}
      .footer{margin-top:24px;font-size:9px;color:#9ca3af;text-align:right}
      @media print{body{margin:10mm}}
    </style></head><body>
    <div class="header">
      <div><h1>Metas e Comissões Aprovadas — ${mes} / ${ano}</h1>
      <h2>Para repasse aos vendedores e ao financeiro — não contém valores de vendas realizadas</h2></div>
      <div class="badge">APROVADO</div>
    </div>
    <div class="note">
      ℹ️ Este documento apresenta as <strong>metas e faixas de comissão aprovadas</strong> para o período.
      Os percentuais de comissão só são pagos quando o vendedor atingir o nível correspondente (Start / Média / Top / Bônus).
    </div>
    <table>
      <thead><tr>
        <th>Vendedor</th><th>Canal</th><th style="text-align:right">Meta Mensal</th>
        <th style="text-align:right">Meta Semanal</th><th style="text-align:right">Bônus/Sem.</th>
        <th style="text-align:center">Start</th><th style="text-align:center">Média</th>
        <th style="text-align:center">Top</th><th style="text-align:center">Bônus</th>
        <th style="text-align:center">Níveis (S/M/T/B)</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="approval">
      <h3 style="font-size:12px;text-transform:uppercase;margin:0 0 8px;letter-spacing:1px">Aprovação das Metas — ${mes} / ${ano}</h3>
      <p style="font-size:11px;margin:0 0 12px">As metas e faixas de comissão acima foram definidas e aprovadas pela diretoria para o período indicado.</p>
      <div class="sig-grid">
        <div><div class="sig-line">&nbsp;</div><div class="sig-label">Assinatura — CEO / Diretor</div></div>
        <div><div class="sig-line">&nbsp;</div><div class="sig-label">Data: _____ / _____ / _________</div></div>
      </div>
    </div>
    <div class="footer">Gerado em: ${geradoEm} — Sistema NEXUS</div>
    <script>window.onload=()=>{window.print()}</script>
    </body></html>`;

    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <div className="space-y-6">
          <DashboardHeader 
            title="Relatório de Pagamento" 
            subtitle="Cálculo de comissões e metas mensais"
          />
          
          <Tabs defaultValue="atual" className="w-full">
            <TabsList className="mb-4 bg-secondary/50 border border-border">
              <TabsTrigger value="atual"><Calculator className="w-4 h-4 mr-2" /> Mês Atual</TabsTrigger>
              <TabsTrigger value="metas"><Target className="w-4 h-4 mr-2" /> Metas Aprovadas</TabsTrigger>
              <TabsTrigger value="historico"><History className="w-4 h-4 mr-2" /> Histórico de Referência</TabsTrigger>
            </TabsList>

            <TabsContent value="atual" className="mt-0 space-y-6">
              <AnimatedCard>
                <div className="flex flex-wrap gap-4 items-end">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Ano</label>
                    <select
                      value={selectedYear}
                      onChange={e => setSelectedYear(Number(e.target.value))}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Mês</label>
                    <select
                      value={selectedMonth}
                      onChange={e => setSelectedMonth(Number(e.target.value))}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
                    </select>
                  </div>
                  <Button onClick={() => { forceRefresh(); refreshGoalsHistory(); }} className="gap-2">
                    <RefreshCw className="w-4 h-4" /> Atualizar
                  </Button>
                  <Button onClick={handlePrintCEOApproval} variant="outline" className="gap-2 border-primary text-primary hover:bg-primary/10">
                    <Printer className="w-4 h-4" /> Imprimir Aprovação CEO
                  </Button>
                  <label className="flex items-center gap-2 text-sm cursor-pointer select-none rounded-md border px-3 py-2" title="Quando marcado, o relatório impresso mostra as metas e deixa todos os valores de vendas, comissões e bônus zerados">
                    <input type="checkbox" className="h-4 w-4" checked={semValoresVendas} onChange={e => setSemValoresVendas(e.target.checked)} />
                    Imprimir sem valores de vendas (só metas)
                  </label>
                </div>
              </AnimatedCard>

              <SellerGoalWeeklyCards
                sellerGoals={goals}
                commissionRates={commissions}
                allData={monthData}
                year={selectedYear}
                month={selectedMonth}
                pendingNfs={pendingNfs}
              />

              {/* Pagamento: valor atual (com NFs pendentes de validação) × sem os pendentes */}
              <AnimatedCard>
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-1 flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-primary" /> Pagamento por vendedor — atual × sem pendentes de validação
                </h3>
                <p className="text-sm text-muted-foreground mb-4">
                  "Atual" soma todas as NFs faturadas. "Sem pendentes" desconta as NFs de Site/Tele Vendas do Magento em nome de vendedor (e refeitas após cancelamento) que o administrador ainda não validou.
                </p>
                {(() => {
                  const tot = (f: (r: typeof reportData[number]) => number) => reportData.reduce((a, r) => a + f(r), 0);
                  const pend = tot(r => r.pendentesValor);
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
                      <div className="rounded-lg border p-3"><div className="text-xs uppercase text-muted-foreground">Total a pagar — atual</div><div className="text-xl font-bold font-mono text-primary">{fmt(tot(r => r.totalReceber))}</div></div>
                      <div className="rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-3"><div className="text-xs uppercase text-amber-700 dark:text-amber-400">Total a pagar — sem pendentes</div><div className="text-xl font-bold font-mono">{fmt(tot(r => r.semPend.totalReceber))}</div></div>
                      <div className="rounded-lg border p-3"><div className="text-xs uppercase text-muted-foreground">Em vendas pendentes de validação</div><div className="text-xl font-bold font-mono text-destructive">{fmt(pend)}</div></div>
                    </div>
                  );
                })()}
                <div className="space-y-3">
                  {reportData.map((r) => {
                    const mudaFaixa = r.pendentesNfs.length > 0 && r.faixas.join("|") !== r.semPend.faixas.join("|");
                    return (
                      <div key={r.vendedor} className="rounded-lg border p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-base font-bold">{r.vendedor}</span>
                          {r.pendentesNfs.length > 0
                            ? <span className="text-sm font-semibold text-amber-700 dark:text-amber-400">{r.pendentesNfs.length} NF(s) pendente(s): {fmt(r.pendentesValor)}</span>
                            : <span className="text-sm text-emerald-600 font-semibold">Sem NFs pendentes</span>}
                        </div>
                        <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                          <div className="rounded-md bg-secondary/40 p-3">
                            <div className="text-xs font-bold uppercase text-muted-foreground mb-1">Atual (com pendentes)</div>
                            <div className="font-mono">Realizado <b>{fmt(r.totalLiquido)}</b> · Meta {fmt(r.totalMeta)} · <b>{r.pctAtingido.toFixed(1)}%</b></div>
                            <div className="mt-1">{r.pctAtingido >= 100 ? <span className="font-bold text-emerald-600">Bate a meta ✓</span> : <span className="font-bold text-destructive">Não bate a meta</span>} · {r.faixas.join(" · ") || "sem faixa"}</div>
                            <div className="mt-1 font-mono">Comissão {fmt(r.comissaoValor)} + bônus {fmt(r.bonusSemanas)} = <b className="text-primary">{fmt(r.totalReceber)}</b></div>
                          </div>
                          <div className="rounded-md border-2 border-amber-500/50 bg-amber-500/10 p-3">
                            <div className="text-xs font-bold uppercase text-amber-700 dark:text-amber-400 mb-1">Sem pendentes</div>
                            <div className="font-mono">Realizado <b>{fmt(r.semPend.totalLiquido)}</b> · Meta {fmt(r.totalMeta)} · <b>{r.semPend.pctAtingido.toFixed(1)}%</b></div>
                            <div className="mt-1">{r.semPend.pctAtingido >= 100 ? <span className="font-bold text-emerald-600">Bate a meta ✓</span> : <span className="font-bold text-destructive">Não bate a meta</span>} · {r.semPend.faixas.join(" · ") || "sem faixa"}</div>
                            <div className="mt-1 font-mono">Comissão {fmt(r.semPend.comissaoValor)} + bônus {fmt(r.semPend.bonusSemanas)} = <b>{fmt(r.semPend.totalReceber)}</b></div>
                          </div>
                        </div>
                        {r.devolvidasDetalhe.length > 0 && (
                          <div className="mt-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                            <div className="font-bold text-destructive">Devoluções abatidas da comissão: {fmt(r.totalDevolvido)} em {r.devolvidasDetalhe.length} NF(s)</div>
                            <ul className="mt-1 space-y-0.5">
                              {r.devolvidasDetalhe.map((n) => (
                                <li key={`${n.nf}-${n.valor}`} className="font-mono">NF {n.nf} · {n.status} · {n.data.split("-").reverse().join("/")} · {n.cliente || "—"} · {n.canal} · <b>{fmt(n.valor)}</b></li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {mudaFaixa && (
                          <div className="mt-2 text-sm font-semibold text-destructive">⚠ A comissão depende da validação das NFs: {r.pendentesNfs.slice(0, 8).join(", ")}{r.pendentesNfs.length > 8 ? "…" : ""}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </AnimatedCard>

              <AnimatedCard>
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary" /> Tabela Completa (para exportação)
                </h3>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-muted/50 border-b">
                        <th className="p-3 text-left">Vendedor</th>
                        <th className="p-3 text-right">Faturado</th>
                        <th className="p-3 text-right" title="Abatido da comissão; não tira da meta">Devolvido</th>
                        <th className="p-3 text-right">Realizado</th>
                        <th className="p-3 text-right">Meta</th>
                        <th className="p-3 text-right">% Meta</th>
                        <th className="p-3 text-right">Comissão</th>
                        <th className="p-3 text-right">Bônus</th>
                        <th className="p-3 text-right font-bold">Total</th>
                        <th className="p-3 text-right text-muted-foreground" title="Faturado em canal sem meta: não entra no cálculo">Fora de meta</th>
                        <th className="p-3 text-right text-amber-700">Pendente</th>
                        <th className="p-3 text-right text-amber-700">Total s/ pend.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.map((row) => (
                        <tr key={row.vendedor} className="border-b hover:bg-muted/30 transition-colors">
                          <td className="p-3 font-medium">{row.vendedor}</td>
                          <td className="p-3 text-right">{fmt(row.totalFaturado)}</td>
                          <td className="p-3 text-right text-red-500">{fmt(row.totalDevolvido)}</td>
                          <td className="p-3 text-right font-semibold">{fmt(row.totalLiquido)}</td>
                          <td className="p-3 text-right">{fmt(row.totalMeta)}</td>
                          <td className="p-3 text-right">
                            <span className={cn(
                              "px-2 py-0.5 rounded-full text-[10px] font-bold",
                              row.pctAtingido >= 100 ? "bg-green-100 text-green-700" :
                              row.pctAtingido >= 80 ? "bg-blue-100 text-blue-700" : "bg-orange-100 text-orange-700"
                            )}>
                              {row.pctAtingido.toFixed(1)}%
                            </span>
                          </td>
                          <td className="p-3 text-right">{fmt(row.comissaoValor)}</td>
                          <td className="p-3 text-right">{fmt(row.bonusSemanas)}</td>
                          <td className="p-3 text-right font-bold text-primary">{fmt(row.totalReceber)}</td>
                          <td className="p-3 text-right text-muted-foreground">{row.foraMetaValor > 0 ? fmt(row.foraMetaValor) : "—"}</td>
                          <td className="p-3 text-right text-amber-700">{fmt(row.pendentesValor)}</td>
                          <td className="p-3 text-right font-bold">{fmt(row.semPend.totalReceber)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AnimatedCard>
            </TabsContent>

            <TabsContent value="metas" className="mt-0 space-y-6">
              <AnimatedCard>
                <div className="flex flex-wrap gap-4 items-center justify-between mb-4">
                  <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                    <Target className="w-4 h-4 text-green-600" /> Metas e Faixas de Comissão — {MONTHS[selectedMonth]} / {selectedYear}
                  </h3>
                  <Button onClick={handlePrintMetasAprovadas} variant="outline" className="gap-2 border-green-600 text-green-600 hover:bg-green-50">
                    <Printer className="w-4 h-4" /> Imprimir Metas Aprovadas
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mb-4 p-3 rounded-md bg-green-500/10 border border-green-500/20">
                  Documento sem valores de vendas realizadas — para repasse às equipes de vendas e financeiro.
                  Comissões só são pagas quando o vendedor atingir o nível configurado.
                </p>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-muted/50 border-b">
                        <th className="p-3 text-left">Vendedor</th>
                        <th className="p-3 text-left">Canal</th>
                        <th className="p-3 text-right">Meta Mensal</th>
                        <th className="p-3 text-right">Meta Semanal</th>
                        <th className="p-3 text-right">Bônus/Sem.</th>
                        <th className="p-3 text-center text-yellow-600">Start</th>
                        <th className="p-3 text-center text-blue-600">Média</th>
                        <th className="p-3 text-center text-green-600">Top</th>
                        <th className="p-3 text-center text-purple-600">Bônus</th>
                        <th className="p-3 text-center text-muted-foreground text-xs">Níveis (S/M/T/B)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {goals.length === 0 ? (
                        <tr><td colSpan={10} className="p-6 text-center text-muted-foreground">Nenhuma meta cadastrada para este período.</td></tr>
                      ) : [...new Set(goals.map(g => g.vendedor))].flatMap(v => {
                        const vGoals = goals.filter(g => g.vendedor === v);
                        return vGoals.map((g, idx) => {
                          const comm = commissions.find(c => c.vendedor === v && (c.canal || "").toLowerCase() === (g.canal || "").toLowerCase());
                          const fmtTier = (val: number | undefined) => !val ? <span className="text-muted-foreground">—</span> : comm?.tier_mode === "valor" ? <span>{fmt(val)}</span> : <span>{val}%</span>;
                          const fmtLvl = (key: "start"|"media"|"top"|"bonus") => { const l = thrOf(comm, key); return comm?.thr_mode === "valor" ? fmt(l) : `${l}%`; };
                          return (
                            <tr key={`${v}-${g.canal}-${idx}`} className="border-b hover:bg-muted/30">
                              <td className="p-3 font-medium">{idx === 0 ? v : <span className="text-muted-foreground text-xs">↳</span>}</td>
                              <td className="p-3 text-muted-foreground">{g.canal || "Geral"}</td>
                              <td className="p-3 text-right font-semibold">{g.meta_valor > 0 ? fmt(g.meta_valor) : "—"}</td>
                              <td className="p-3 text-right">{g.meta_semanal > 0 ? fmt(g.meta_semanal) : "—"}</td>
                              <td className="p-3 text-right">{g.bonus_semanal > 0 ? fmt(g.bonus_semanal) : "—"}</td>
                              <td className="p-3 text-center text-yellow-600 font-mono">{fmtTier(comm?.pct_start)}</td>
                              <td className="p-3 text-center text-blue-600 font-mono">{fmtTier(comm?.pct_media)}</td>
                              <td className="p-3 text-center text-green-600 font-mono">{fmtTier(comm?.pct_top)}</td>
                              <td className="p-3 text-center text-purple-600 font-mono">{fmtTier(comm?.pct_bonus)}</td>
                              <td className="p-3 text-center text-xs text-muted-foreground font-mono">
                                {comm ? `${fmtLvl("start")} / ${fmtLvl("media")} / ${fmtLvl("top")} / ${fmtLvl("bonus")}` : "—"}
                              </td>
                            </tr>
                          );
                        });
                      })}
                    </tbody>
                  </table>
                </div>
              </AnimatedCard>
            </TabsContent>

            <TabsContent value="historico" className="mt-0">
              <AnimatedCard>
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                  <History className="w-4 h-4 text-primary" /> Comparativo Mês a Mês
                </h3>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-muted/50 border-b">
                        <th className="p-3 text-left">Período</th>
                        <th className="p-3 text-right">Meta Total</th>
                        <th className="p-3 text-right">Realizado</th>
                        <th className="p-3 text-right">% Atingimento</th>
                        <th className="p-3 text-right text-primary">Comissões Pagas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyData.length === 0 ? (
                        <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">Nenhum histórico encontrado.</td></tr>
                      ) : historyData.map(h => (
                        <tr key={h.id} className="border-b hover:bg-muted/30 transition-colors">
                          <td className="p-3 font-medium capitalize">{h.mesNome} / {h.ano}</td>
                          <td className="p-3 text-right">{fmt(h.metaTotal)}</td>
                          <td className="p-3 text-right font-semibold">{fmt(h.liquidoTotal)}</td>
                          <td className="p-3 text-right">
                            <span className={cn(
                              "px-2 py-0.5 rounded-full text-[10px] font-bold",
                              h.pctAtingido >= 100 ? "bg-green-100 text-green-700" :
                              h.pctAtingido >= 80 ? "bg-blue-100 text-blue-700" : "bg-orange-100 text-orange-700"
                            )}>
                              {h.pctAtingido.toFixed(1)}%
                            </span>
                          </td>
                          <td className="p-3 text-right font-bold text-primary">{fmt(h.comissaoTotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AnimatedCard>
            </TabsContent>
          </Tabs>
        </div>
      </AnimatedPage>

      <Dialog open={!!previewUrl} onOpenChange={(open) => { if (!open) closePreview(); }}>
        <DialogContent className="max-w-4xl h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Pré-visualização do PDF</DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto rounded-md border border-border bg-muted/20 p-4">
            {previewPages.length > 0 ? (
              <div className="mx-auto flex max-w-3xl flex-col gap-6">
                {previewPages.map((page, index) => (
                  <div key={`${index}-${page.length}`} className="overflow-hidden rounded-md border border-border bg-background shadow-sm">
                    <img
                      src={page}
                      alt={`Prévia da página ${index + 1} do PDF`}
                      className="w-full h-auto"
                      loading="lazy"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Nenhuma página disponível para pré-visualização.
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closePreview}>Cancelar</Button>
            <Button variant="outline" onClick={handlePrintPreview} className="gap-2">
              <Printer className="w-4 h-4" /> Imprimir
            </Button>
            <Button onClick={handleDownloadPdf} className="gap-2">
              <Download className="w-4 h-4" /> Baixar PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default RelatorioPagamentoPage;