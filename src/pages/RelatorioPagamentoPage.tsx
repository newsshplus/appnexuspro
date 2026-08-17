import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useCachedData } from "@/hooks/useCachedData";
import { useSync } from "@/contexts/SyncContext";
import { format, startOfMonth, endOfMonth, startOfWeek, addDays, getDate, getDaysInMonth } from "date-fns";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useActivityLog } from "@/hooks/useActivityLog";
import { FileText, Download, Eye, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { getJsonCache, removeCacheKey, setCacheString, setJsonCache } from "@/lib/persistent-cache";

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

interface CommissionRate {
  vendedor: string;
  canal: string;
  percentual: number;
  pct_start: number;
  pct_media: number;
  pct_top: number;
  pct_bonus: number;
  /** Attainment levels configured in Metas (defaults: 60/80/100/101) */
  thr_mode?: "pct" | "valor";
  thr_start?: number;
  thr_media?: number;
  thr_top?: number;
  thr_bonus?: number;
}

const DEFAULT_THR = { start: 60, media: 80, top: 100, bonus: 101 };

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
  const reportRef = useRef<HTMLDivElement>(null);
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth());
  const [allData, setAllData] = useState<SalesOrder[]>([]);
  const [goals, setGoals] = useState<SellerGoal[]>([]);
  const [commissions, setCommissions] = useState<CommissionRate[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [previewPages, setPreviewPages] = useState<string[]>([]);

  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [previewUrl]);

  const paymentCacheKeyRef = useRef<string | null>(null);

  const loadData = useCallback(async (_force = false) => {
    const allowedScope = canSeeAll ? "all" : (allowedSellers || []).map(s => s.trim().toLowerCase()).sort().join("|");
    const cacheKey = `pagamento_cache_v1_${selectedYear}_${selectedMonth}_${allowedScope}`;
    const cacheTsKey = `pagamento_cache_v1_ts_${selectedYear}_${selectedMonth}_${allowedScope}`;

    if (!_force && paymentCacheKeyRef.current !== cacheKey) {
      try {
        const cached = await getJsonCache<{
            allData: SalesOrder[];
            goals: SellerGoal[];
            commissions: CommissionRate[];
          }>(cacheKey);
        if (cached) {
          setAllData(cached.allData || []);
          setGoals(cached.goals || []);
          setCommissions(cached.commissions || []);
          paymentCacheKeyRef.current = cacheKey;
          return;
        }
      } catch {}
    }

    startSync("Carregando pagamentos");
    try {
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
        updateProgress(Math.min(80, bc * 20), rows.length);
        if (data.length < 1000) break;
      }
      const [goalsRes, commRes] = await Promise.all([
        supabase.from("seller_goals").select("vendedor, meta_valor, meta_semanal, bonus_semanal, canal").eq("mes", month).eq("ano", selectedYear),
        supabase.from("commission_rates").select("vendedor, canal, percentual, pct_start, pct_media, pct_top, pct_bonus, thr_mode, thr_start, thr_media, thr_top, thr_bonus"),
      ]);
      const nextAllData = filterSales(rows);
      const allGoals = (goalsRes.data as SellerGoal[]) || [];
      const allComm = (commRes.data as CommissionRate[]) || [];
      const allowed = new Set((allowedSellers || []).map(s => s.trim().toLowerCase()));
      const nextGoals = canSeeAll ? allGoals : allGoals.filter(g => allowed.has((g.vendedor || "").trim().toLowerCase()));
      const nextCommissions = canSeeAll ? allComm : allComm.filter(c => allowed.has((c.vendedor || "").trim().toLowerCase()));

      setAllData(nextAllData);
      setGoals(nextGoals);
      setCommissions(nextCommissions);
      paymentCacheKeyRef.current = cacheKey;
      updateProgress(95);

      try {
        setJsonCache(cacheKey, { allData: nextAllData, goals: nextGoals, commissions: nextCommissions });
        setCacheString(cacheTsKey, String(Date.now()));
      } catch {
        try { removeCacheKey(cacheKey); removeCacheKey(cacheTsKey); } catch {}
      }
    } catch (err) {
      console.error(err);
      toast({ title: "Erro ao carregar dados", variant: "destructive" });
    } finally {
      endSync();
    }
  }, [selectedMonth, selectedYear, canSeeAll, allowedSellers, filterSales, startSync, updateProgress, endSync]);

  const bgRefreshPayment = useCallback(async (cacheKey: string, cacheTsKey: string) => {
    startSync("Atualizando pagamentos");
    try {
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
        updateProgress(Math.min(80, bc * 20), rows.length);
        if (data.length < 1000) break;
      }
      const [goalsRes, commRes] = await Promise.all([
        supabase.from("seller_goals").select("vendedor, meta_valor, meta_semanal, bonus_semanal, canal").eq("mes", month).eq("ano", selectedYear),
        supabase.from("commission_rates").select("vendedor, canal, percentual, pct_start, pct_media, pct_top, pct_bonus, thr_mode, thr_start, thr_media, thr_top, thr_bonus"),
      ]);
      const nextAllData = filterSales(rows);
      const allowed = new Set((allowedSellers || []).map(s => s.trim().toLowerCase()));
      const nextGoals = canSeeAll ? (goalsRes.data || []) as SellerGoal[] : ((goalsRes.data || []) as SellerGoal[]).filter(g => allowed.has((g.vendedor || "").trim().toLowerCase()));
      const nextCommissions = canSeeAll ? (commRes.data || []) as CommissionRate[] : ((commRes.data || []) as CommissionRate[]).filter(c => allowed.has((c.vendedor || "").trim().toLowerCase()));
      setAllData(nextAllData);
      setGoals(nextGoals);
      setCommissions(nextCommissions);
      try {
        setJsonCache(cacheKey, { allData: nextAllData, goals: nextGoals, commissions: nextCommissions });
        setCacheString(cacheTsKey, String(Date.now()));
      } catch {}
    } catch (err) {
      console.error("[bg-sync-pay]", err);
    } finally {
      endSync();
    }
  }, [selectedMonth, selectedYear, canSeeAll, allowedSellers, filterSales, startSync, updateProgress, endSync]);

  useEffect(() => { void loadData(false); }, [loadData]);

  // Log every time user loads/changes the report period
  useEffect(() => {
    logAction("page_access", `Consultou Pagamento — ${MONTHS[selectedMonth]}/${selectedYear}`, "/pagamento");
  }, [selectedMonth, selectedYear]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const today = new Date();
    const daysInMonth = getDaysInMonth(new Date(selectedYear, selectedMonth));
    const currentDay = selectedYear === today.getFullYear() && selectedMonth === today.getMonth() ? getDate(today) : daysInMonth;

    return vendedores.map(vendedor => {
      const vendedorGoals = goals.filter(g => g.vendedor === vendedor);
      const vendedorSales = monthData.filter(d => d.vendedora === vendedor);
      const vendedorComms = commissions.filter(c => c.vendedor === vendedor);

      // Sales by status
      const faturadas = vendedorSales.filter(d => d.status === "Faturada");
      // Dedup devoluções/cancelamentos por NF+status para não inflar quando o sync
      // gera múltiplas linhas SHEET-* para o mesmo pedido cancelado/devolvido.
      const dedupByKey = <T extends { numero_pedido?: any; status?: any; valor_sem_frete?: any; valor_total?: any }>(arr: T[]) => {
        const seen = new Map<string, T>();
        for (const d of arr) {
          const nf = String(d.numero_pedido ?? "").trim();
          const val = d.valor_sem_frete || d.valor_total || 0;
          // Se NF vazio ou começa com SHEET-, agrupa por status+valor+cliente para não somar 20x a mesma devolução
          const key = nf && !nf.startsWith("SHEET-")
            ? `${d.status}|${nf}`
            : `${d.status}|${(d as any).cliente ?? ""}|${val}|${(d as any).data_pedido?.substring(0,10) ?? ""}`;
          if (!seen.has(key)) seen.set(key, d);
        }
        return Array.from(seen.values());
      };
      const devolvidas = dedupByKey(vendedorSales.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)));
      const canceladas = dedupByKey(vendedorSales.filter(d => d.status === "Cancelada"));

      const totalFaturado = faturadas.reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const totalDevolvido = devolvidas.reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const totalCancelado = canceladas.reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      // Líquido para comissão = Faturado (conforme solicitado, o status Faturada já desconta cancelamentos e devoluções nos processos anteriores)
      const totalLiquido = totalFaturado;

      // Deduction details
      const deducoes = [...devolvidas, ...canceladas].map(d => ({
        nf: d.numero_pedido,
        cliente: d.cliente,
        valor: d.valor_sem_frete || d.valor_total || 0,
        status: d.status,
        data: d.data_pedido,
      }));


      // Per-channel commission calc — skip channels with no real meta
      const channels = vendedorGoals.filter(g => g.meta_valor > 0).map(goal => {
        const canalKey = goal.canal || "";
        const canalSales = canalKey
          ? vendedorSales.filter(d => d.categoria === canalKey || d.canal === canalKey)
          : vendedorSales;

        const canalFaturado = canalSales.filter(d => d.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
        const canalDevolvido = canalSales.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
        const canalCancelado = canalSales.filter(d => d.status === "Cancelada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
        // Líquido para comissão = Faturado (conforme solicitado, o status Faturada já desconta cancelamentos e devoluções nos processos anteriores)
        const canalLiquido = canalFaturado;
        const pct = goal.meta_valor > 0 ? Math.round((canalLiquido / goal.meta_valor) * 100) : 0;

        // Find commission rate
        const comm = vendedorComms.find(c => c.canal === canalKey || (!c.canal && !canalKey));

        // Determine tier using the levels configured in Metas; pct_* are commission rates
        // Bônus is ADDITIVE: pct_top + pct_bonus when the bonus level is reached
        let tierName = "Abaixo do Start";
        let commPct = 0;
        if (comm) {
          if (comm.pct_bonus > 0 && hitLevel(comm, "bonus", pct, canalLiquido)) { tierName = "Bônus"; commPct = (comm.pct_top || 0) + comm.pct_bonus; }
          else if (comm.pct_top > 0 && hitLevel(comm, "top", pct, canalLiquido)) { tierName = "Top"; commPct = comm.pct_top; }
          else if (comm.pct_media > 0 && hitLevel(comm, "media", pct, canalLiquido)) { tierName = "Média"; commPct = comm.pct_media; }
          else if (comm.pct_start > 0 && hitLevel(comm, "start", pct, canalLiquido)) { tierName = "Start"; commPct = comm.pct_start; }
        }

        const comissaoValor = canalLiquido * (commPct / 100);

        // Weekly goals
        const weeks: { weekLabel: string; meta: number; realizado: number; atingiu: boolean }[] = [];
        const monthStart = new Date(selectedYear, selectedMonth, 1);
        const monthEnd = endOfMonth(monthStart);
        let weekStart = startOfWeek(monthStart, { weekStartsOn: 1 });
        let weekNum = 1;
        while (weekStart <= monthEnd) {
          const weekEnd = addDays(weekStart, 5); // Mon-Sat
          const wStartStr = format(weekStart < monthStart ? monthStart : weekStart, "yyyy-MM-dd");
          const wEndStr = format(weekEnd > monthEnd ? monthEnd : weekEnd, "yyyy-MM-dd");
          const weekSales = canalSales.filter(d => {
            const date = d.data_pedido?.substring(0, 10);
            // Real net weekly sales: only Faturada, no returns, no cancellations, valor_sem_frete
            return date && date >= wStartStr && date <= wEndStr && d.status === "Faturada";
          });
          const weekReal = weekSales.reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
          weeks.push({
            weekLabel: `Semana ${weekNum} (${format(weekStart < monthStart ? monthStart : weekStart, "dd/MM")} - ${format(weekEnd > monthEnd ? monthEnd : weekEnd, "dd/MM")})`,
            meta: goal.meta_semanal,
            realizado: weekReal,
            atingiu: goal.meta_semanal > 0 && weekReal >= goal.meta_semanal,
          });
          weekStart = addDays(weekStart, 7);
          weekNum++;
        }

        const bonusSemanal = goal.bonus_semanal || 0;
        const semanasAtingidasCanal = weeks.filter(w => w.atingiu).length;
        const totalBonusSemanal = bonusSemanal * semanasAtingidasCanal;

        return {
          canal: canalKey || "Geral",
          meta: goal.meta_valor,
          metaSemanal: goal.meta_semanal,
          bonusSemanal,
          realizado: canalLiquido,
          pct,
          tierName,
          commPct,
          comissaoValor,
          totalBonusSemanal,
          weeks,
          pctStart: comm?.pct_start || 0,
          pctMedia: comm?.pct_media || 0,
          pctTop: comm?.pct_top || 0,
          pctBonus: comm?.pct_bonus || 0,
          hitStart: hitLevel(comm, "start", pct, canalLiquido),
          hitMedia: hitLevel(comm, "media", pct, canalLiquido),
          hitTop: hitLevel(comm, "top", pct, canalLiquido),
          hitBonus: hitLevel(comm, "bonus", pct, canalLiquido),
        };
      });

      const totalComissao = channels.reduce((s, c) => s + c.comissaoValor, 0);
      const totalBonusSemanal = channels.reduce((s, c) => s + c.totalBonusSemanal, 0);
      const totalDeducoes = totalDevolvido + totalCancelado;
      const semanasAtingidas = channels.reduce((s, c) => s + c.weeks.filter(w => w.atingiu).length, 0);
      const totalSemanas = channels.reduce((s, c) => s + c.weeks.length, 0);

      return {
        vendedor,
        totalFaturado,
        totalDevolvido,
        totalCancelado,
        totalLiquido,
        totalComissao,
        totalBonusSemanal,
        totalDeducoes,
        deducoes,
        channels,
        semanasAtingidas,
        totalSemanas,
        valorFinal: totalComissao + totalBonusSemanal,
      };
    }).sort((a, b) => b.totalLiquido - a.totalLiquido);
  }, [monthData, goals, commissions, selectedYear, selectedMonth]);

  const buildPdfDocument = async () => {
    const { default: html2canvas } = await import("html2canvas");
    const { default: jsPDF } = await import("jspdf");

    if (!reportRef.current) {
      throw new Error("Conteúdo do relatório não encontrado.");
    }

    const reportElement = reportRef.current;
    const sectionElements = Array.from(reportElement.querySelectorAll<HTMLElement>("[data-pdf-section]"));
    const elementsToRender = sectionElements.length > 0 ? sectionElements : [reportElement];

    const pdf = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const pageHeightMm = pdf.internal.pageSize.getHeight();
    const marginMm = 8;
    const contentWidthMm = pageWidthMm - marginMm * 2;
    const contentHeightMm = pageHeightMm - marginMm * 2;
    const sectionGapMm = 8;
    const previewPxPerMm = 5;
    const pagePreviewUrls: string[] = [];

    const createPreviewCanvas = () => {
      const previewCanvas = document.createElement("canvas");
      previewCanvas.width = Math.round(pageWidthMm * previewPxPerMm);
      previewCanvas.height = Math.round(pageHeightMm * previewPxPerMm);

      const previewContext = previewCanvas.getContext("2d");
      if (!previewContext) {
        throw new Error("Não foi possível preparar a pré-visualização do PDF.");
      }

      previewContext.fillStyle = "#ffffff";
      previewContext.fillRect(0, 0, previewCanvas.width, previewCanvas.height);

      return { previewCanvas, previewContext };
    };

    let { previewCanvas, previewContext } = createPreviewCanvas();
    let currentY = marginMm;
    let hasContentOnPage = false;

    const finalizePreviewPage = () => {
      if (hasContentOnPage) {
        pagePreviewUrls.push(previewCanvas.toDataURL("image/png"));
      }
    };

    const startNewPage = () => {
      if (!hasContentOnPage) return;

      finalizePreviewPage();
      pdf.addPage();
      ({ previewCanvas, previewContext } = createPreviewCanvas());
      currentY = marginMm;
      hasContentOnPage = false;
    };

    const drawCanvasOnPage = (canvas: HTMLCanvasElement, drawHeightMm: number) => {
      const imageData = canvas.toDataURL("image/png");
      pdf.addImage(imageData, "PNG", marginMm, currentY, contentWidthMm, drawHeightMm, undefined, "FAST");
      previewContext.drawImage(
        canvas,
        marginMm * previewPxPerMm,
        currentY * previewPxPerMm,
        contentWidthMm * previewPxPerMm,
        drawHeightMm * previewPxPerMm,
      );

      currentY += drawHeightMm;
      hasContentOnPage = true;
    };

    for (const section of elementsToRender) {
      const sectionCanvas = await html2canvas(section, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: Math.max(section.scrollWidth, reportElement.scrollWidth),
      });

      const sectionHeightMm = (sectionCanvas.height * contentWidthMm) / sectionCanvas.width;
      const fitsCurrentPage = currentY === marginMm || currentY + sectionHeightMm <= pageHeightMm - marginMm;

      if (sectionHeightMm <= contentHeightMm) {
        if (!fitsCurrentPage) {
          startNewPage();
        }

        drawCanvasOnPage(sectionCanvas, sectionHeightMm);
        currentY += sectionGapMm;
        continue;
      }

      if (currentY > marginMm) {
        startNewPage();
      }

      const fullPageSliceHeightPx = Math.floor((sectionCanvas.width * contentHeightMm) / contentWidthMm);
      const overlapPx = Math.max(18, Math.floor(fullPageSliceHeightPx * 0.035));
      let srcY = 0;

      while (srcY < sectionCanvas.height) {
        const availableHeightMm = pageHeightMm - marginMm - currentY;
        const availableHeightPx = Math.max(1, Math.floor((sectionCanvas.width * availableHeightMm) / contentWidthMm));
        const remainingHeightPx = sectionCanvas.height - srcY;
        const sliceHeightPx = Math.min(availableHeightPx, remainingHeightPx);

        const sliceCanvas = document.createElement("canvas");
        sliceCanvas.width = sectionCanvas.width;
        sliceCanvas.height = Math.max(1, Math.ceil(sliceHeightPx));

        const sliceContext = sliceCanvas.getContext("2d");
        if (!sliceContext) {
          throw new Error("Não foi possível preparar uma das páginas do PDF.");
        }

        sliceContext.drawImage(
          sectionCanvas,
          0,
          srcY,
          sectionCanvas.width,
          sliceHeightPx,
          0,
          0,
          sectionCanvas.width,
          sliceHeightPx,
        );

        const drawHeightMm = (sliceHeightPx * contentWidthMm) / sectionCanvas.width;
        drawCanvasOnPage(sliceCanvas, drawHeightMm);

        if (srcY + sliceHeightPx >= sectionCanvas.height) {
          break;
        }

        srcY += Math.max(1, Math.floor(sliceHeightPx - overlapPx));
        startNewPage();
      }

      currentY += sectionGapMm;
    }

    finalizePreviewPage();

    return {
      blob: pdf.output("blob"),
      pagePreviewUrls,
    };
  };

  const generatePreview = async () => {
    try {
      await logAction("pdf_export", `Relatório de Pagamento PDF — ${MONTHS[selectedMonth]}/${selectedYear}`, "/pagamento");
    } catch (_) {}

    setExporting(true);
    try {
      const { blob, pagePreviewUrls } = await buildPdfDocument();
      const url = URL.createObjectURL(blob);

      if (previewUrl) URL.revokeObjectURL(previewUrl);

      setPdfBlob(blob);
      setPreviewUrl(url);
      setPreviewPages(pagePreviewUrls);
      toast({ title: "Pré-visualização pronta", description: "Confira as páginas antes de baixar." });
    } catch (err: any) {
      console.error(err);
      toast({ title: "Erro ao gerar PDF", description: err.message, variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!pdfBlob) return;

    const downloadUrl = URL.createObjectURL(pdfBlob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `relatorio-pagamento-${MONTHS[selectedMonth]}-${selectedYear}.pdf`;
    link.click();
    URL.revokeObjectURL(downloadUrl);
    toast({ title: "PDF exportado com sucesso!" });
    closePreview();
  };

  const handlePrintPreview = () => {
    if (!previewUrl) return;
    const printWindow = window.open(previewUrl, "_blank");
    if (printWindow) {
      printWindow.addEventListener("load", () => { printWindow.print(); });
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPdfBlob(null);
    setPreviewPages([]);
  };

  const handlePrint = async () => {
    try {
      await logAction("print_report", `Imprimiu Relatório de Pagamento — ${MONTHS[selectedMonth]}/${selectedYear}`, "/pagamento");
    } catch (_) {}
    window.print();
  };

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <DashboardHeader title="Relatório de Pagamento" subtitle="Comissões, metas semanais, deduções e aprovação" />

          <div className="space-y-6">
            {/* Controls */}
            <AnimatedCard delay={0.03} hover={false} className="rounded-xl border border-border bg-card p-5 print:hidden">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Ano</label>
                  <select value={selectedYear} onChange={e => setSelectedYear(Number(e.target.value))}
                    className="px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground">
                    {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Mês</label>
                  <select value={selectedMonth} onChange={e => setSelectedMonth(Number(e.target.value))}
                    className="px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground">
                    {MONTHS.map((m, i) => <option key={i} value={i}>{m}</option>)}
                  </select>
                </div>
                <Button onClick={generatePreview} disabled={exporting || loading} variant="outline" className="gap-2 font-mono">
                  {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                  {exporting ? "Gerando..." : "Visualizar PDF"}
                </Button>
                <Button onClick={handlePrint} variant="outline" className="gap-2 font-mono">
                  <Printer className="w-4 h-4" /> Imprimir
                </Button>
              </div>
            </AnimatedCard>

            {(
              /* Report content */
                <div ref={reportRef} className="space-y-6 bg-white text-black p-8 rounded-xl print:p-4 print:shadow-none" style={{ fontFamily: "Arial, sans-serif" }}>
                {/* Report Header */}
                  <div data-pdf-section className="text-center border-b-2 border-black pb-4 mb-6">
                  <h1 className="text-2xl font-bold">RELATÓRIO DE PAGAMENTO — COMISSÕES</h1>
                  <p className="text-lg mt-1">{MONTHS[selectedMonth]} / {selectedYear}</p>
                  <p className="text-sm text-gray-500 mt-1">Gerado em: {format(new Date(), "dd/MM/yyyy 'às' HH:mm")}</p>
                </div>

                {reportData.length === 0 ? (
                  <p className="text-center text-gray-500 py-10">Nenhuma meta cadastrada para o período selecionado.</p>
                ) : (
                  reportData.map((seller, si) => (
                      <div key={seller.vendedor} data-pdf-section className="border border-gray-300 rounded-lg p-5 mb-6 break-inside-avoid">
                      {/* Seller header */}
                      <div className="bg-gray-100 -mx-5 -mt-5 px-5 py-3 rounded-t-lg border-b border-gray-300 mb-4">
                        <h2 className="text-xl font-bold">{si + 1}. {seller.vendedor}</h2>
                      </div>

                      {/* Summary */}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
                        <div className="border border-gray-200 rounded-lg p-3">
                          <span className="text-xs text-gray-500 block">Total Faturado</span>
                          <span className="text-lg font-bold text-green-700">{fmt(seller.totalFaturado)}</span>
                        </div>
                        <div className="border border-gray-200 rounded-lg p-3">
                          <span className="text-xs text-gray-500 block">Devoluções</span>
                          <span className="text-lg font-bold text-red-600">-{fmt(seller.totalDevolvido)}</span>
                        </div>
                        <div className="border border-gray-200 rounded-lg p-3">
                          <span className="text-xs text-gray-500 block">Cancelamentos</span>
                          <span className="text-lg font-bold text-orange-600">-{fmt(seller.totalCancelado)}</span>
                        </div>
                        <div className="border border-gray-200 rounded-lg p-3 bg-blue-50">
                          <span className="text-xs text-gray-500 block">Líquido p/ Comissão</span>
                          <span className="text-lg font-bold text-blue-800">{fmt(seller.totalLiquido)}</span>
                        </div>
                      </div>

                      {/* Per-channel details */}
                      {seller.channels.map((ch, ci) => (
                        <div key={ch.canal} className="mb-5 border border-gray-200 rounded-lg overflow-hidden">
                          <div className="bg-gray-50 px-4 py-2 border-b border-gray-200 flex items-center justify-between">
                            <span className="font-bold text-base">Canal: {ch.canal}</span>
                            <span className={`text-sm font-bold px-3 py-1 rounded-full ${
                              ch.tierName === "Bônus" ? "bg-purple-100 text-purple-800" :
                              ch.tierName === "Top" ? "bg-green-100 text-green-800" :
                              ch.tierName === "Média" ? "bg-blue-100 text-blue-800" :
                              ch.tierName === "Start" ? "bg-yellow-100 text-yellow-800" :
                              "bg-red-100 text-red-800"
                            }`}>
                              Faixa: {ch.tierName} ({ch.pct}%)
                            </span>
                          </div>

                          <div className="p-4 space-y-4">
                            {/* Meta vs Realizado */}
                            <div className="grid grid-cols-3 gap-3 text-sm">
                              <div>
                                <span className="text-gray-500 block">Meta Mensal</span>
                                <span className="font-bold text-base">{fmt(ch.meta)}</span>
                              </div>
                              <div>
                                <span className="text-gray-500 block">Realizado (Líq.)</span>
                                <span className="font-bold text-base">{fmt(ch.realizado)}</span>
                              </div>
                              <div>
                                <span className="text-gray-500 block">Atingimento</span>
                                <span className={`font-bold text-base ${ch.pct >= 100 ? "text-green-700" : ch.pct >= 80 ? "text-blue-700" : "text-red-700"}`}>{ch.pct}%</span>
                              </div>
                            </div>

                            {/* Tiers reference - show threshold + commission rate */}
                            <div className="flex gap-2 text-xs">
                              {ch.pctStart > 0 && <span className={`px-2 py-1 rounded ${ch.hitStart ? "bg-yellow-100 text-yellow-800 font-bold" : "bg-gray-100 text-gray-400"}`}>Start: {ch.pctStart}%</span>}
                              {ch.pctMedia > 0 && <span className={`px-2 py-1 rounded ${ch.hitMedia ? "bg-blue-100 text-blue-800 font-bold" : "bg-gray-100 text-gray-400"}`}>Média: {ch.pctMedia}%</span>}
                              {ch.pctTop > 0 && <span className={`px-2 py-1 rounded ${ch.hitTop ? "bg-green-100 text-green-800 font-bold" : "bg-gray-100 text-gray-400"}`}>Top: {ch.pctTop}%</span>}
                              {ch.pctBonus > 0 && <span className={`px-2 py-1 rounded ${ch.hitBonus ? "bg-purple-100 text-purple-800 font-bold" : "bg-gray-100 text-gray-400"}`}>Bônus: {ch.pctBonus}%</span>}
                            </div>

                            {/* Congratulations for monthly goal */}
                            {ch.pct >= 100 && (
                              <div className="bg-green-100 border border-green-300 rounded-lg p-3 text-center">
                                <span className="text-lg">🎉🏆</span>
                                <p className="text-sm font-bold text-green-800 mt-1">
                                  Parabéns! Meta mensal atingida! ({ch.pct}%)
                                </p>
                                {ch.tierName === "Bônus" && <p className="text-xs text-purple-700 font-bold mt-1">🚀 EXTRAORDINÁRIO — Faixa Bônus!</p>}
                                {ch.tierName === "Top" && <p className="text-xs text-green-700 font-bold mt-1">⭐ Excelente — Faixa Top!</p>}
                              </div>
                            )}

                            {/* Commission calc */}
                            <div className={`border rounded-lg p-3 ${ch.comissaoValor > 0 ? "bg-green-50 border-green-200" : "bg-gray-50 border-gray-200"}`}>
                              <div className="flex justify-between items-center">
                                <span className="text-sm">Comissão ({ch.commPct}% sobre {fmt(ch.realizado)})</span>
                                <span className={`text-lg font-bold ${ch.comissaoValor > 0 ? "text-green-800" : "text-gray-500"}`}>{fmt(ch.comissaoValor)}</span>
                              </div>
                            </div>

                            {/* Weekly bonus */}
                            {ch.bonusSemanal > 0 && (
                              <div className={`border rounded-lg p-3 ${ch.totalBonusSemanal > 0 ? "bg-yellow-50 border-yellow-200" : "bg-gray-50 border-gray-200"}`}>
                                <div className="flex justify-between items-center">
                                  <span className="text-sm">Bônus Semanal ({fmt(ch.bonusSemanal)} × {ch.weeks.filter(w => w.atingiu).length} semana(s))</span>
                                  <span className={`text-lg font-bold ${ch.totalBonusSemanal > 0 ? "text-yellow-700" : "text-gray-500"}`}>{fmt(ch.totalBonusSemanal)}</span>
                                </div>
                              </div>
                            )}

                            {/* Weekly goals - only show when meta_semanal > 0 */}
                            {ch.metaSemanal > 0 && (
                            <div>
                              <h4 className="text-sm font-bold mb-2 text-gray-700">Metas Semanais (Meta: {fmt(ch.metaSemanal)})</h4>
                              <table className="w-full text-sm border-collapse">
                                <thead>
                                  <tr className="bg-gray-50">
                                    <th className="border border-gray-200 px-3 py-1.5 text-left">Semana</th>
                                    <th className="border border-gray-200 px-3 py-1.5 text-right">Meta</th>
                                    <th className="border border-gray-200 px-3 py-1.5 text-right">Realizado</th>
                                    <th className="border border-gray-200 px-3 py-1.5 text-center">Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {ch.weeks.map((w, wi) => (
                                    <tr key={wi} className={w.atingiu ? "bg-green-50" : ""}>
                                      <td className="border border-gray-200 px-3 py-1.5">{w.weekLabel}</td>
                                      <td className="border border-gray-200 px-3 py-1.5 text-right">{fmt(w.meta)}</td>
                                      <td className="border border-gray-200 px-3 py-1.5 text-right font-bold">{fmt(w.realizado)}</td>
                                      <td className={`border border-gray-200 px-3 py-1.5 text-center font-bold ${w.atingiu ? "text-green-700" : "text-red-600"}`}>
                                        {w.atingiu ? "✅ Atingida 🎉" : "❌ Não atingida"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              <p className="text-xs text-gray-500 mt-1">
                                Semanas atingidas: {ch.weeks.filter(w => w.atingiu).length} de {ch.weeks.length}
                              </p>
                            </div>
                            )}
                          </div>
                        </div>
                      ))}

                      {/* Deductions detail */}
                      {seller.deducoes.length > 0 && (
                        <div className="mb-4">
                          <h4 className="text-sm font-bold mb-2 text-red-700">Deduções — Devoluções e Cancelamentos</h4>
                          <table className="w-full text-sm border-collapse">
                            <thead>
                              <tr className="bg-red-50">
                                <th className="border border-gray-200 px-3 py-1.5 text-left">NF / Pedido</th>
                                <th className="border border-gray-200 px-3 py-1.5 text-left">Cliente</th>
                                <th className="border border-gray-200 px-3 py-1.5 text-left">Status</th>
                                <th className="border border-gray-200 px-3 py-1.5 text-left">Data</th>
                                <th className="border border-gray-200 px-3 py-1.5 text-right">Valor Deduzido</th>
                              </tr>
                            </thead>
                            <tbody>
                              {seller.deducoes.map((d, di) => (
                                <tr key={di}>
                                  <td className="border border-gray-200 px-3 py-1.5 font-mono font-bold">{d.nf}</td>
                                  <td className="border border-gray-200 px-3 py-1.5">{d.cliente}</td>
                                  <td className="border border-gray-200 px-3 py-1.5">
                                    <span className={`text-xs px-2 py-0.5 rounded font-bold ${
                                      d.status === "Cancelada" ? "bg-orange-100 text-orange-800" : "bg-red-100 text-red-800"
                                    }`}>{d.status}</span>
                                  </td>
                                  <td className="border border-gray-200 px-3 py-1.5">{d.data ? format(new Date(d.data + "T00:00:00"), "dd/MM/yyyy") : "-"}</td>
                                  <td className="border border-gray-200 px-3 py-1.5 text-right font-bold text-red-700">-{fmt(d.valor)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="bg-red-50 font-bold">
                                <td colSpan={4} className="border border-gray-200 px-3 py-2 text-right">Total Deduções:</td>
                                <td className="border border-gray-200 px-3 py-2 text-right text-red-800">-{fmt(seller.totalDeducoes)}</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      )}

                      {/* Final totals */}
                      <div className="border-t-2 border-black pt-4 mt-4">
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
                          <div className="bg-gray-50 rounded-lg p-3">
                            <span className="text-gray-500 block text-xs">Semanas Atingidas</span>
                            <span className="text-lg font-bold">{seller.semanasAtingidas}/{seller.totalSemanas}</span>
                          </div>
                          <div className="bg-yellow-50 rounded-lg p-3">
                            <span className="text-gray-500 block text-xs">Bônus Semanal</span>
                            <span className="text-lg font-bold text-yellow-700">{fmt(seller.totalBonusSemanal)}</span>
                          </div>
                          <div className="bg-gray-50 rounded-lg p-3">
                            <span className="text-gray-500 block text-xs">Total Deduções</span>
                            <span className="text-lg font-bold text-red-700">-{fmt(seller.totalDeducoes)}</span>
                          </div>
                          <div className="bg-blue-50 rounded-lg p-3">
                            <span className="text-gray-500 block text-xs">Total Comissão Bruta</span>
                            <span className="text-lg font-bold text-blue-800">{fmt(seller.totalComissao)}</span>
                          </div>
                          <div className="bg-green-50 rounded-lg p-3 border-2 border-green-300">
                            <span className="text-gray-500 block text-xs">Valor a Pagar</span>
                            <span className="text-xl font-bold text-green-800">{fmt(seller.valorFinal)}</span>
                            {seller.totalBonusSemanal > 0 && <span className="text-xs text-gray-500 block">(Comissão + Bônus Sem.)</span>}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}

                {/* Approval section */}
                {reportData.length > 0 && (
                    <div data-pdf-section className="border-t-2 border-black pt-6 mt-8">
                    <div className="grid grid-cols-2 gap-4 mb-8">
                      <div className="bg-green-50 border border-green-300 rounded-lg p-4 text-center">
                        <span className="text-sm text-gray-500 block">Total Geral a Pagar</span>
                        <span className="text-2xl font-bold text-green-800">
                          {fmt(reportData.reduce((s, r) => s + r.valorFinal, 0))}
                        </span>
                      </div>
                      <div className="bg-red-50 border border-red-300 rounded-lg p-4 text-center">
                        <span className="text-sm text-gray-500 block">Total Deduções</span>
                        <span className="text-2xl font-bold text-red-800">
                          -{fmt(reportData.reduce((s, r) => s + r.totalDeducoes, 0))}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-8 mt-16 text-center text-sm">
                      <div>
                        <div className="border-t border-black pt-2 mx-4">Elaborado por</div>
                      </div>
                      <div>
                        <div className="border-t border-black pt-2 mx-4">Conferido por</div>
                      </div>
                      <div>
                        <div className="border-t border-black pt-2 mx-4">Aprovado pela Direção</div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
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
      </main>
    </div>
  );
};

export default RelatorioPagamentoPage;
