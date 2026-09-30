import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useCachedData } from "@/hooks/useCachedData";
import { useSync } from "@/contexts/SyncContext";
import { format, startOfMonth, endOfMonth, startOfWeek, addDays, getDate, getDaysInMonth } from "date-fns";

import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useActivityLog } from "@/hooks/useActivityLog";
import { FileText, Download, Eye, Loader2, Printer, RefreshCw, Calculator, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/hooks/use-toast";
import { getJsonCache, removeCacheKey, setCacheString, setJsonCache } from "@/lib/persistent-cache";
import { cn } from "@/lib/utils";
import SellerGoalWeeklyCards from "@/components/SellerGoalWeeklyCards";

const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const YEARS = [2024, 2025, 2026];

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

function dedupByKey<T extends { numero_pedido?: any; status?: any; valor_sem_frete?: any; valor_total?: any; cliente?: any; data_pedido?: any }>(arr: T[]): T[] {
  const seen = new Map<string, T>();
  for (const d of arr) {
    const nf = String(d.numero_pedido ?? "").trim();
    const val = d.valor_sem_frete || d.valor_total || 0;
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
        .reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0);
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
      const { data, error } = await supabase.from("sales_orders").select("*").range(from, from + 999);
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

  // Build report per seller
  const reportData = useMemo(() => {
    const vendedores = [...new Set(goals.map(g => g.vendedor))];
    const daysInMonth = getDaysInMonth(new Date(selectedYear, selectedMonth));
    
    return vendedores.map(vendedor => {
      const vendedorGoals = goals.filter(g => g.vendedor === vendedor);
      const vendedorSales = monthData.filter(d => d.vendedora === vendedor);
      const vendedorComms = commissions.filter(c => c.vendedor === vendedor);

      // Sales by status
      const faturadas = vendedorSales.filter(d => d.status === "Faturada");
      const devolvidas = dedupByKey(vendedorSales.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)));

      const totalFaturado = faturadas.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0);
      const totalDevolvido = devolvidas.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0);
      const totalLiquido = totalFaturado - totalDevolvido;
      
      const totalMeta = vendedorGoals.reduce((a, b) => a + (b.meta_valor || 0), 0);
      const pctAtingido = totalMeta > 0 ? (totalLiquido / totalMeta) * 100 : 0;

      const bonusSemanas = computeEarnedWeekBonus(vendedorGoals, faturadas, selectedYear, selectedMonth);

      // Simple commission logic for report
      let comissaoValor = 0;
      vendedorComms.forEach(c => {
        const canalSales = faturadas.filter(s => s.canal === c.canal || s.categoria === c.canal);
        const canalDev = devolvidas.filter(s => s.canal === c.canal || s.categoria === c.canal);
        const canalLiq = canalSales.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0) - 
                        canalDev.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0);
        
        let rate = c.percentual || 0;
        let tierHit = false;
        if (hitLevel(c, "bonus", pctAtingido, totalLiquido)) { rate = c.pct_bonus; tierHit = true; }
        else if (hitLevel(c, "top", pctAtingido, totalLiquido)) { rate = c.pct_top; tierHit = true; }
        else if (hitLevel(c, "media", pctAtingido, totalLiquido)) { rate = c.pct_media; tierHit = true; }
        else if (hitLevel(c, "start", pctAtingido, totalLiquido)) { rate = c.pct_start; tierHit = true; }

        // Só aplica comissão se alguma faixa foi atingida (tierHit).
        // Quando tier_mode === "valor", pct_* guarda valor fixo em R$.
        if (tierHit) {
          comissaoValor += c.tier_mode === "valor" ? rate : canalLiq * (rate / 100);
        }
      });

      return {
        vendedor,
        totalFaturado,
        totalDevolvido,
        totalLiquido,
        totalMeta,
        pctAtingido,
        comissaoValor,
        bonusSemanas,
        totalReceber: comissaoValor + bonusSemanas
      };
    }).sort((a, b) => b.totalLiquido - a.totalLiquido);
  }, [goals, monthData, commissions, selectedYear, selectedMonth]);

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

        const faturadas = vendedorSales.filter(d => d.status === "Faturada");
        const devolvidas = dedupByKey(vendedorSales.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)));

        const totalFaturado = faturadas.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0);
        const totalDevolvido = devolvidas.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0);
        const totalLiquido = totalFaturado - totalDevolvido;
        const tMeta = vendedorGoals.reduce((a, b) => a + (b.meta_valor || 0), 0);
        const pctAtingido = tMeta > 0 ? (totalLiquido / tMeta) * 100 : 0;

        let comissaoValor = 0;
        vendedorComms.forEach(c => {
          const canalSales = faturadas.filter(s => s.canal === c.canal || s.categoria === c.canal);
          const canalDev = devolvidas.filter(s => s.canal === c.canal || s.categoria === c.canal);
          const canalLiq = canalSales.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0) -
                          canalDev.reduce((a, b) => a + (b.valor_sem_frete || b.valor_total || 0), 0);

          let rate = c.percentual || 0;
          let tierHit = false;
          if (hitLevel(c, "bonus", pctAtingido, totalLiquido)) { rate = c.pct_bonus; tierHit = true; }
          else if (hitLevel(c, "top", pctAtingido, totalLiquido)) { rate = c.pct_top; tierHit = true; }
          else if (hitLevel(c, "media", pctAtingido, totalLiquido)) { rate = c.pct_media; tierHit = true; }
          else if (hitLevel(c, "start", pctAtingido, totalLiquido)) { rate = c.pct_start; tierHit = true; }

          if (tierHit) {
            comissaoValor += c.tier_mode === "valor" ? rate : canalLiq * (rate / 100);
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
                </div>
              </AnimatedCard>

              <SellerGoalWeeklyCards
                sellerGoals={goals}
                commissionRates={commissions}
                allData={monthData}
                year={selectedYear}
                month={selectedMonth}
              />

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
                        <th className="p-3 text-right">Devolvido</th>
                        <th className="p-3 text-right">Líquido</th>
                        <th className="p-3 text-right">Meta</th>
                        <th className="p-3 text-right">% Meta</th>
                        <th className="p-3 text-right">Comissão</th>
                        <th className="p-3 text-right">Bônus</th>
                        <th className="p-3 text-right font-bold">Total</th>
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
                        </tr>
                      ))}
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
                        <th className="p-3 text-right">Líquido Atingido</th>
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