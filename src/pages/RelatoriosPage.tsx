import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { enrichMagentoShipping } from "@/lib/magentoShipping";
import PedidoAuditDialog from "@/components/audit/PedidoAuditDialog";
import { isSiteOrderWithSeller, NEUTRAL_SELLERS, magentoPlatformOf, fetchPedidosRefeitos, type PedidoRefeito } from "@/lib/auditApi";
import { saleValue, isCountableSale } from "@/lib/salesRules";
import { useCachedData } from "@/hooks/useCachedData";
import { useSync } from "@/contexts/SyncContext";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import SalesDashboard from "@/components/SalesDashboard";
import { SalesReconciliation } from "@/components/SalesReconciliation";
import { supabase } from "@/integrations/supabase/client";

import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useAuth } from "@/hooks/useAuth";
import { useAiTokens } from "@/hooks/useAiTokens";
import { useActivityLog } from "@/hooks/useActivityLog";
import {
  FileText, Upload, RefreshCw, Printer, Search, Users, DollarSign,
  TrendingUp, XCircle, RotateCcw, MapPin, Building2, ShoppingCart, BarChart3,
  Link2, FileSpreadsheet, Loader2, CheckCircle, CalendarIcon, Sparkles, Download, Target, Percent, Brain, AlertTriangle
} from "lucide-react";
import {
  Bar, BarChart, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid,
  PieChart, Pie, Cell, Legend, AreaChart, Area
} from "recharts";
import { toast } from "@/hooks/use-toast";
import SmartInsights from "@/components/SmartInsights";
import { GoalGaugeBar } from "@/components/GoalGauge";
import { 
  sheetUrlToCsv, 
  fetchSheetData, 
  detectAmbiguousDateFormat, 
  parseSheetDate,
  AmbiguousDateFormat,
  dedupeSalesOrderUpserts,
  ensureUniqueOrderIds,
  normalizeSheetIdentifier,
} from "@/lib/google-sheets";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import ReactMarkdown from "react-markdown";
import { ExportPageButton } from "@/components/ExportPageButton";
import SaleDetailDialog from "@/components/SaleDetailDialog";
import {
  getCacheString,
  getJsonCache,
  getJsonCacheSync,
  removeCacheKey,
  setCacheString,
  setJsonCache,
} from "@/lib/persistent-cache";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface SalesOrder {
  id: string;
  numero_pedido: string;
  data_pedido: string;
  vendedora: string;
  cliente: string;
  sku: string;
  descricao: string;
  quantidade: number;
  valor_unitario: number;
  valor_total: number;
  status: string;
  empresa: string;
  canal: string;
  cidade: string;
  estado: string;
  tipo_cliente: string;
  valor_frete: number;
  valor_sem_frete: number;
  icms_uf_destino: number;
  forma_pagto: string;
  categoria: string;
  matriz_filial: string;
  transportadora?: string;
}

const PAGE_SIZE = 200;
const MONTHS = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
const PIE_COLORS = [
  "hsl(var(--primary))", "hsl(var(--accent))", "hsl(var(--destructive))",
  "hsl(45 80% 55%)", "hsl(280 60% 55%)", "hsl(200 70% 50%)",
  "hsl(150 60% 45%)", "hsl(330 60% 55%)"
];

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 8,
  fontFamily: "JetBrains Mono",
  fontSize: 13,
  padding: '8px 12px',
  boxShadow: "0 8px 32px -8px rgba(0,0,0,0.4)",
};

const formatCurrency = (val: number) =>
  `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatCurrencyShort = formatCurrency;

const SHEETS_URL_KEY = "relatorios_sheets_url";
const SHEETS_GID_KEY = "relatorios_sheets_gid";
const RELATORIOS_CACHE_KEY = "relatorios_sales_cache_v4";
const RELATORIOS_CACHE_TS_KEY = "relatorios_sales_cache_v4_ts";
const CACHE_MAX_AGE = 12 * 60 * 60 * 1000;
const REL_SALES_SELECT = "id,numero_pedido,data_pedido,vendedora,cliente,nome_cliente,sku,descricao,quantidade,valor_unitario,valor_total,status,empresa,canal,cidade,estado,tipo_cliente,valor_frete,valor_sem_frete,icms_uf_destino,forma_pagto,categoria,matriz_filial,requisicao_parceiro,observacoes,tipo_frete,transportadora";

const RelatoriosPage = () => {
  const { canUpload, canAudit, user, accessReady } = useAuth();
  const { logAction } = useActivityLog();
  const { consumeToken, hasTokens, tokensRemaining, refreshTokens } = useAiTokens();
  const { filterSales, canSeeAll, allowedSellers } = useSalesFilter();
  const { startSync, updateProgress, endSync } = useSync();
  const [allData, setAllData] = useState<SalesOrder[]>(() => {
    try {
      return getJsonCacheSync<SalesOrder[]>(RELATORIOS_CACHE_KEY) || [];
    } catch {}
    return [];
  });
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [sheetUrl, setSheetUrl] = useState(() => localStorage.getItem(SHEETS_URL_KEY) || "");
  const [sheetGid, setSheetGid] = useState(() => localStorage.getItem(SHEETS_GID_KEY) || "0");
  const [sheetSyncing, setSheetSyncing] = useState(false);
  const [sheetStatus, setSheetStatus] = useState<"idle" | "success" | "error">("idle");
  const [sheetRowCount, setSheetRowCount] = useState(0);

  useEffect(() => {
    const loadSettings = async () => {
      const { data } = await (supabase as any).from("system_settings").select("key, value").in("key", ["sheets_url", "sheets_gid"]);
      if (data) {
        data.forEach((s: any) => {
          if (s.key === "sheets_url" && s.value) { setSheetUrl(s.value); localStorage.setItem(SHEETS_URL_KEY, s.value); }
          if (s.key === "sheets_gid" && s.value) { setSheetGid(s.value); localStorage.setItem(SHEETS_GID_KEY, s.value); }
        });
      }
    };
    loadSettings();
  }, []);

  const [dateFrom, setDateFrom] = useState<Date>(() => {
    try { const v = localStorage.getItem("rel_filter_dateFrom"); if (v) return new Date(v); } catch {} return startOfMonth(new Date());
  });
  const [dateTo, setDateTo] = useState<Date>(() => {
    try { const v = localStorage.getItem("rel_filter_dateTo"); if (v) return new Date(v); } catch {} return new Date();
  });
  const [filterStatus, setFilterStatus] = useState(() => localStorage.getItem("rel_filter_status") || "all");
  const [filterVendedora, setFilterVendedora] = useState(() => localStorage.getItem("rel_filter_vendedora") || "all");
  const [filterYear, setFilterYear] = useState(() => Number(localStorage.getItem("rel_filter_year") || new Date().getFullYear()));
  const [filterMonth, setFilterMonth] = useState(() => Number(localStorage.getItem("rel_filter_month") || new Date().getMonth()));
  const [searchTerm, setSearchTerm] = useState(() => localStorage.getItem("rel_filter_search") || "");
  const [tablePage, setTablePage] = useState(0);
  const [tableSearch, setTableSearch] = useState("");
  const [validationTab, setValidationTab] = useState<"pending" | "validated" | "all">("all");

  useEffect(() => { localStorage.setItem("rel_filter_dateFrom", dateFrom.toISOString()); }, [dateFrom]);
  useEffect(() => { localStorage.setItem("rel_filter_dateTo", dateTo.toISOString()); }, [dateTo]);
  useEffect(() => { localStorage.setItem("rel_filter_status", filterStatus); }, [filterStatus]);
  useEffect(() => { localStorage.setItem("rel_filter_vendedora", filterVendedora); }, [filterVendedora]);
  useEffect(() => { localStorage.setItem("rel_filter_year", String(filterYear)); }, [filterYear]);
  useEffect(() => { localStorage.setItem("rel_filter_month", String(filterMonth)); }, [filterMonth]);
  useEffect(() => { localStorage.setItem("rel_filter_search", searchTerm); }, [searchTerm]);

  const [vendedoras, setVendedoras] = useState<string[]>(() => {
    try { const v = localStorage.getItem("rel_vendedoras"); if (v) return JSON.parse(v); } catch {} return [];
  });
  useEffect(() => { try { localStorage.setItem("rel_vendedoras", JSON.stringify(vendedoras)); } catch {} }, [vendedoras]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const syncLockRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [aiAnalysis, setAiAnalysis] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [goalsAiAnalysis, setGoalsAiAnalysis] = useState("");
  const [goalsAiLoading, setGoalsAiLoading] = useState(false);
  const [coachAiResult, setCoachAiResult] = useState("");
  const [coachAiLoading, setCoachAiLoading] = useState(false);

  const [aiNicho, setAiNicho] = useState("");
  const [aiSiteUrl, setAiSiteUrl] = useState("");

  const YEARS = Array.from({ length: new Date().getFullYear() + 4 - 2024 + 1 }, (_, i) => 2024 + i); // 2024 até 4 anos à frente
  const defaultCompareFrom = new Date(new Date().getFullYear() - 1, new Date().getMonth(), 1);
  const defaultCompareTo = new Date(new Date().getFullYear() - 1, new Date().getMonth(), new Date().getDate());
  const [compareYear, setCompareYear] = useState(new Date().getFullYear() - 1);
  const [compareFrom, setCompareFrom] = useState<Date>(defaultCompareFrom);
  const [compareTo, setCompareTo] = useState<Date>(defaultCompareTo);

  const shiftDateToYear = (baseDate: Date, targetYear: number) => {
    const maxDay = new Date(targetYear, baseDate.getMonth() + 1, 0).getDate();
    return new Date(targetYear, baseDate.getMonth(), Math.min(baseDate.getDate(), maxDay));
  };

  const handleCompareYearChange = useCallback((year: number) => {
    setCompareYear(year);
    setCompareFrom((prev) => shiftDateToYear(prev, year));
    setCompareTo((prev) => shiftDateToYear(prev, year));
  }, []);

  const [sellerGoals, setSellerGoals] = useState<Array<{ vendedor: string; meta_valor: number; meta_semanal?: number; canal: string }>>([]);
  const [commissionRates, setCommissionRates] = useState<Array<{ vendedor: string; canal: string; percentual: number; pct_start: number; pct_media: number; pct_top: number; pct_bonus: number }>>([]);

  const [vendedorDetail, setVendedorDetail] = useState<string | null>(null);
  const [saleDetail, setSaleDetail] = useState<SalesOrder | null>(null);

  const fetchSalesData = useCallback(async () => {
    const allRows: SalesOrder[] = [];
    let from = 0;
    const batchSize = 1000;
    let batchCount = 0;
    while (true) {
      const { data, error } = await supabase.from("sales_orders").select(REL_SALES_SELECT).order("id", { ascending: true }).range(from, from + batchSize - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      allRows.push(...(data as SalesOrder[]));
      from += batchSize;
      batchCount++;
      if (typeof updateProgress === "function") updateProgress(Math.min(90, batchCount * 20), allRows.length);
      if (data.length < batchSize) break;
    }
    return filterSales(allRows);
  }, [filterSales]);

  const { data: cachedSales, refreshing: syncing, refresh: forceRefresh } = useCachedData<SalesOrder[]>(
    "relatorios_sales_v5",
    fetchSalesData,
    {
      onSuccess: (data) => {
        setAllData(data);
        setVendedoras([...new Set(data.map(d => d.vendedora).filter(Boolean))] as string[]);
        setLastUpdated(new Date());
      }
    }
  );

  useEffect(() => {
    if (cachedSales) {
      setAllData(cachedSales);
      setVendedoras([...new Set(cachedSales.map(d => d.vendedora).filter(Boolean))] as string[]);
      getCacheString(RELATORIOS_CACHE_TS_KEY).then(ts => {
        if (ts) setLastUpdated(new Date(Number(ts)));
      });
    }
  }, [cachedSales]);

  const loadAllData = useCallback(async (force = false) => {
    if (force) await forceRefresh();
  }, [forceRefresh]);

  const backgroundRefreshRelatorios = useCallback(async () => {
    startSync("Atualizando relatórios");
    try {
      const allRows: SalesOrder[] = [];
      let from = 0;
      let batchCount = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select(REL_SALES_SELECT).order("id", { ascending: true }).range(from, from + 999);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...(data as SalesOrder[]));
        from += 1000;
        batchCount++;
        updateProgress(Math.min(90, batchCount * 20), allRows.length);
        if (data.length < 1000) break;
      }
      const filtered = filterSales(allRows);
      setAllData(filtered);
      setVendedoras([...new Set(filtered.map(d => d.vendedora).filter(Boolean))] as string[]);
      setLastUpdated(new Date());
    } finally {
      endSync();
    }
  }, [filterSales, startSync, updateProgress, endSync]);

  useEffect(() => { loadAllData(false); }, []);

  useEffect(() => {
    const hydrateLatestCache = () => void loadAllData(false);
    window.addEventListener("nexus:sales-cache-updated", hydrateLatestCache);
    return () => window.removeEventListener("nexus:sales-cache-updated", hydrateLatestCache);
  }, [loadAllData]);

  useEffect(() => {
    const loadGoalsComm = async () => {
      const month = dateFrom.getMonth() + 1;
      const year = dateFrom.getFullYear();
      const [goalsRes, commRes] = await Promise.all([
        supabase.from("seller_goals").select("vendedor, meta_valor, meta_semanal, canal").eq("mes", month).eq("ano", year),
        supabase.from("commission_rates").select("vendedor, canal, percentual, pct_start, pct_media, pct_top, pct_bonus"),
      ]);
      const allGoals = (goalsRes.data as any[]) || [];
      const allComm = (commRes.data as any[]) || [];
      if (canSeeAll) {
        setSellerGoals(allGoals);
        setCommissionRates(allComm);
      } else {
        const allowed = new Set((allowedSellers || []).map(s => s.trim().toLowerCase()));
        setSellerGoals(allGoals.filter(g => allowed.has((g.vendedor || "").trim().toLowerCase())));
        setCommissionRates(allComm.filter(c => allowed.has((c.vendedor || "").trim().toLowerCase())));
      }
    };
    loadGoalsComm();
  }, [dateFrom, canSeeAll, allowedSellers]);

  const syncFromSheet = useCallback(async (silent = false): Promise<boolean> => {
    if (syncLockRef.current) return false;
    syncLockRef.current = true;

    const savedUrl = sheetUrl || localStorage.getItem(SHEETS_URL_KEY) || "";
    const savedGid = sheetGid || localStorage.getItem(SHEETS_GID_KEY) || "0";

    if (!savedUrl) {
      syncLockRef.current = false;
      return false;
    }

    const csvUrl = sheetUrlToCsv(savedUrl, savedGid);
    if (!csvUrl) {
      if (!silent) {
        setSheetStatus("error");
        toast({ title: "URL inválida", variant: "destructive" });
      }
      syncLockRef.current = false;
      return false;
    }

    setSheetSyncing(true);
    if (!silent) setSheetStatus("idle");

    try {
      const rows = await fetchSheetData(csvUrl);
      if (rows.length === 0) {
        if (!silent) {
          setSheetStatus("error");
          toast({ title: "Planilha vazia", variant: "destructive" });
        }
        return false;
      }

      const detectedDateFormat = detectAmbiguousDateFormat(rows);
      const rawMapped = rows.map((r, idx) => {
        const parsedDate = parseSheetDate(r.data, detectedDateFormat);
        if (!parsedDate) return null;

        const fallbackId = `SHEET-${parsedDate}-${(r.cliente || "").slice(0, 20)}-${(r.representante || "").slice(0, 15)}-${(r.empresa || "").slice(0, 10)}`;
        const numeroPedido = normalizeSheetIdentifier(r.nota) || fallbackId;

        return {
          numero_pedido: numeroPedido,
          data_pedido: parsedDate,
          vendedora: r.representante || "", cliente: r.cliente || "", sku: r.sku || "", descricao: r.descricao || "",
          quantidade: r.quantidade || 1, valor_unitario: r.valorUnitario || r.valorSemFrete || 0,
          valor_total: r.valorSemFrete || 0, valor_sem_frete: r.valorSemFrete || 0,
          status: r.status || "Faturada", empresa: r.empresa || "", canal: r.canal || "",
          cidade: r.cidade || "", estado: r.estado || "", tipo_cliente: r.tipoCliente || "",
          valor_frete: r.valorFrete || 0, icms_uf_destino: r.icmsUfDestino || 0,
          forma_pagto: r.formaPagto || "", categoria: r.categoria || "", matriz_filial: r.matrizFilial || "",
          tipo_frete: r.tipoFrete || "",
          transportadora: r.transportadora || "",
          requisicao_parceiro: (r.requisicaoParceiro || "").toString().trim().replace(/^"|"$/g, "") || null,
          nome_cliente: (r.nomeCliente || "").toString().trim() || null,
        };
      }).filter((r): r is NonNullable<typeof r> => !!r).filter(r => r.numero_pedido);

      const uniqueMapped = ensureUniqueOrderIds(dedupeSalesOrderUpserts(rawMapped));

      const freightByNf = new Map<string, { valor_frete: number; tipo_frete: string }>();
      for (const r of uniqueMapped) {
        const existing = freightByNf.get(r.numero_pedido);
        if (!existing) {
          freightByNf.set(r.numero_pedido, { valor_frete: r.valor_frete, tipo_frete: r.tipo_frete });
        } else {
          if (r.valor_frete > existing.valor_frete) existing.valor_frete = r.valor_frete;
          if (!existing.tipo_frete && r.tipo_frete) existing.tipo_frete = r.tipo_frete;
        }
      }

      const mapped = uniqueMapped.map(r => {
        const agg = freightByNf.get(r.numero_pedido);
        return agg ? { ...r, valor_frete: agg.valor_frete, tipo_frete: agg.tipo_frete } : r;
      });

      if (mapped.length === 0) throw new Error("Nenhuma venda válida foi encontrada. Confira as colunas de data, pedido e SKU da planilha.");

      const batchSize = 200;
      for (let i = 0; i < mapped.length; i += batchSize) {
        const { error } = await supabase.from("sales_orders").upsert(mapped.slice(i, i + batchSize), { onConflict: "numero_pedido" });
        if (error) throw new Error(error.message || "Erro ao inserir dados");
      }

      setSheetRowCount(mapped.length);
      setSheetStatus("success");
      if (!silent) {
        toast({ title: "Google Sheets sincronizado", description: `${mapped.length} registros importados.` });
      }
      await loadAllData(true);
      return true;
    } catch (err: unknown) {
      setSheetStatus("error");
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      if (!silent) toast({ title: "Erro ao sincronizar", description: errMsg, variant: "destructive" });
      return false;
    } finally {
      setSheetSyncing(false);
      syncLockRef.current = false;
    }
  }, [sheetUrl, sheetGid, loadAllData]);

  useEffect(() => {
    // A planilha é sincronizada pelo "Atualizar Tudo" (global); aqui só recarrega os dados do banco ao terminar.
    const handler = () => { void loadAllData(true); };
    window.addEventListener("nexus:system-sync-completed", handler);
    return () => { window.removeEventListener("nexus:system-sync-completed", handler); };
  }, [loadAllData]);

  const dateFromStr = format(dateFrom, "yyyy-MM-dd");
  const dateToStr = format(dateTo, "yyyy-MM-dd");

  const periodFiltered = useMemo(() => allData.filter(d => {
    const date = d.data_pedido;
    if (!date) return false;
    const dateStr = date.substring(0, 10);
    if (dateStr < dateFromStr || dateStr > dateToStr) return false;
    if (d.categoria === "Interna") return false;
    return true;
  }), [allData, dateFromStr, dateToStr]);

  const activeVendedoras = useMemo(
    () => [...new Set(periodFiltered.map(d => d.vendedora).filter(Boolean))].sort(),
    [periodFiltered]
  );

  useEffect(() => {
    if (filterVendedora !== "all" && !activeVendedoras.includes(filterVendedora)) setFilterVendedora("all");
  }, [activeVendedoras, filterVendedora]);

  const matchesReportFilters = (d: SalesOrder) => {
    if (d.categoria === "Interna") return false;
    if (filterStatus !== "all" && d.status !== filterStatus) return false;
    if (filterVendedora !== "all" && d.vendedora !== filterVendedora) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      if (!(d.vendedora?.toLowerCase().includes(q) || d.cliente?.toLowerCase().includes(q) || (d as any).nome_cliente?.toLowerCase?.().includes(q) || d.numero_pedido?.toLowerCase().includes(q) || d.sku?.toLowerCase().includes(q))) return false;
    }
    return true;
  };

  const filtered = periodFiltered.filter(matchesReportFilters);
  // Mantém a mesma selecção de vendedor, estado e pesquisa, mas sem cortar as datas.
  // O dashboard precisa do histórico completo para calcular os períodos de comparação.
  const comparisonFiltered = allData.filter(matchesReportFilters);

  const [magentoReload, setMagentoReload] = useState(0);
  const [magentoInfo, setMagentoInfo] = useState<Map<string, { coupon_code: string | null; customer_note: string | null; platform: string | null; hasShipping: boolean }>>(new Map());
  useEffect(() => {
    const ids = Array.from(new Set(allData.map((d: any) => (d.requisicao_parceiro || "").toString().trim()).filter(Boolean)));
    if (ids.length === 0) { setMagentoInfo(new Map()); return; }
    let cancel = false;
    (async () => {
      try {
        const m = new Map<string, { coupon_code: string | null; customer_note: string | null; platform: string | null; hasShipping: boolean }>();
        const BATCH = 100;
        for (let i = 0; i < ids.length && !cancel; i += BATCH) {
          const chunk = ids.slice(i, i + BATCH);
          const { data } = await supabase
            .from("magento_orders")
            .select("*")
            .in("increment_id", chunk);
          (data || []).forEach((r: any) => {
            const info = { coupon_code: r.coupon_code, customer_note: r.customer_note, platform: magentoPlatformOf(r), hasShipping: !!(r.shipping_description || r.shipping_method) };
            if (r.increment_id) m.set(r.increment_id, info);
            if (r.magento_order_id) m.set(r.magento_order_id, info);
          });
        }
        if (!cancel) setMagentoInfo(m);
        // Pedidos que podem exigir validação e ainda sem dados de envio: busca no Magento e recarrega (uma vez por pedido).
        const withInfo = new Set<string>();
        for (const [k, v] of m) if (v.hasShipping) withInfo.add(k);
        const need = allData.filter((d: any) => isSiteOrderWithSeller(d)).map((d: any) => (d.requisicao_parceiro || "").toString().trim()).filter((r: string) => r && !withInfo.has(r));
        if (!cancel && (await enrichMagentoShipping(need))) setMagentoReload((n) => n + 1);
      } catch (e) { console.warn("[magento-info]", e); }
    })();
    return () => { cancel = true; };
  }, [allData, magentoReload]);

  // NFs refeitas em nome de vendedor após cancelamento de pedido do site (só auditor): exigem validação e mostram a NF cancelada.
  const [auditNf, setAuditNf] = useState<string | null>(null);
  const [refeitos, setRefeitos] = useState<Map<string, PedidoRefeito>>(new Map());
  useEffect(() => {
    if (!canAudit || !accessReady) { setRefeitos(new Map()); return; }
    let alive = true;
    fetchPedidosRefeitos(dateFromStr, dateToStr)
      .then((r) => { if (alive) setRefeitos(new Map(r.map((x) => [String(x.numero_pedido).trim(), x]))); })
      .catch((e) => console.warn("[refeitos]", e));
    return () => { alive = false; };
  }, [canAudit, accessReady, dateFromStr, dateToStr]);

  type ValidationInfo = { by_name: string | null; by_email: string | null; at: string };
  type SalesValidationRow = { numero_pedido: string; validated_by_email: string | null; validated_by_name: string | null; validated_at: string };
  const [validations, setValidations] = useState<Map<string, ValidationInfo>>(new Map());
  const loadValidations = useCallback(async () => {
    if (!accessReady || !user) return;
    if (allData.length === 0) { setValidations(new Map()); return; }
    try {
      const nums = Array.from(new Set(allData.map((o) => (o.numero_pedido ?? "").toString().trim()).filter(Boolean)));
      const m = new Map<string, ValidationInfo>();
      for (let i = 0; i < nums.length; i += 100) {
        const { data, error } = await supabase
          .from("sales_validations" as any)
          .select("numero_pedido,validated_by_email,validated_by_name,validated_at")
          .in("numero_pedido", nums.slice(i, i + 100));
        if (error) throw error;
        ((data || []) as unknown as SalesValidationRow[]).forEach((r) => m.set((r.numero_pedido ?? "").toString().trim(), { by_name: r.validated_by_name, by_email: r.validated_by_email, at: r.validated_at }));
      }
      setValidations(m);
    } catch (e) { console.warn("[validations]", e); }
  }, [accessReady, allData, user]);
  useEffect(() => { void loadValidations(); }, [loadValidations]);

  const handleValidate = useCallback(async (numeroPedido: string) => {
    if (!user) { toast({ title: "Faça login para validar", variant: "destructive" }); return; }
    const key = (numeroPedido ?? "").toString().trim();
    const name = (user.user_metadata as any)?.full_name || user.email || "";
    const { data: existing, error: existingError } = await supabase
      .from("sales_validations" as any)
      .select("numero_pedido,validated_by_email,validated_by_name,validated_at")
      .eq("numero_pedido", key)
      .maybeSingle();
    if (existingError) { toast({ title: "Erro ao verificar validação", description: existingError.message, variant: "destructive" }); return; }
    if (existing) {
      const row = existing as unknown as SalesValidationRow;
      setValidations(prev => { const m = new Map(prev); m.set(key, { by_name: row.validated_by_name, by_email: row.validated_by_email, at: row.validated_at }); return m; });
      toast({ title: "Pedido já validado ✅", description: `Por ${row.validated_by_name || row.validated_by_email || "usuário"}` });
      return;
    }
    const payload = { numero_pedido: key, validated_by: user.id, validated_by_email: user.email, validated_by_name: name, validated_at: new Date().toISOString() };
    const { error } = await supabase
      .from("sales_validations" as any)
      .insert(payload as any);
    if (error) { toast({ title: "Erro ao validar", description: error.message, variant: "destructive" }); return; }
    setValidations(prev => { const m = new Map(prev); m.set(key, { by_name: name, by_email: user.email || null, at: payload.validated_at }); return m; });
    toast({ title: "Pedido validado ✅", description: `Por ${name}` });
  }, [user]);

  // Desfaz a validação (pedido validado por engano): volta para "Pendentes de Validação". Só auditor.
  const handleUnvalidate = useCallback(async (numeroPedido: string) => {
    const key = (numeroPedido ?? "").toString().trim();
    if (!canAudit || !key) return;
    if (!window.confirm(`Desfazer a validação da NF ${key}? Ela volta para "Pendentes de Validação".`)) return;
    const { data, error } = await supabase.from("sales_validations" as any).delete().eq("numero_pedido", key).select("numero_pedido");
    if (error) { toast({ title: "Erro ao desfazer validação", description: error.message, variant: "destructive" }); return; }
    if (!data || (data as any[]).length === 0) {
      toast({ title: "Não foi possível desfazer", description: "Sem permissão no banco (aplique o SQL da Fase 4) ou a validação já não existe.", variant: "destructive" });
      return;
    }
    setValidations(prev => { const m = new Map(prev); m.delete(key); return m; });
    try { logAction("validation_revoked", `Desfez a validação da NF ${key}`, "/relatorios"); } catch { /* log é opcional */ }
    toast({ title: "Validação desfeita", description: `NF ${key} voltou para Pendentes de Validação.` });
  }, [canAudit, logAction]);

  const totalFaturada = filtered.filter(d => isCountableSale(d)).reduce((s, d) => s + saleValue(d), 0);
  const totalCancelada = filtered.filter(d => d.status === "Cancelada").reduce((s, d) => s + saleValue(d), 0);
  const totalDevolvida = filtered.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((s, d) => s + saleValue(d), 0);
  const numClientes = new Set(filtered.map(d => d.numero_pedido).filter(Boolean)).size;
  const allStatuses = [...new Set(filtered.map(d => d.status || "N/A"))];

  const tableFiltered = (() => {
    const q = tableSearch.trim().toLowerCase();
    let base = q ? filtered.filter((o: any) =>
      o.numero_pedido?.toLowerCase().includes(q) ||
      o.cliente?.toLowerCase().includes(q) ||
      o.nome_cliente?.toLowerCase().includes(q) ||
      o.requisicao_parceiro?.toLowerCase().includes(q) ||
      o.vendedora?.toLowerCase().includes(q)
    ) : filtered;
    if (validationTab !== "all") {
      base = base.filter((o: any) => {
        const key = (o.numero_pedido ?? "").toString().trim();
        const isValidated = !!(key && validations.get(key));
        if (validationTab === "validated") return isValidated;
        const reqParc = ((o as any).requisicao_parceiro || "").toString().trim();
        const mInfo = reqParc ? magentoInfo.get(reqParc) : undefined;
        const isTeleVendas = ((o as any).categoria || "").toString().trim().toLowerCase() === "tele vendas";
        const neutral = NEUTRAL_SELLERS.includes((o.vendedora || "").toString().trim().toLowerCase());
        const hasCoupon = isTeleVendas && !neutral && !!mInfo?.coupon_code;
        const hasNote = isTeleVendas && !neutral && !!mInfo?.customer_note;
        // Só Site / Tele Vendas do Magento, e nunca HF ou Horus. Mercado Livre, Amazon etc. não entram.
        const ruleHit = (isSiteOrderWithSeller(o, mInfo?.platform) && (canAudit || isTeleVendas)) || (canAudit && refeitos.has(key));
        const highlight = ruleHit || hasCoupon || hasNote;
        return highlight && !isValidated;
      });
    }
    const sorted = [...base].sort((a: any, b: any) => {
      const da = a.data_pedido ? new Date(a.data_pedido).getTime() : 0;
      const db = b.data_pedido ? new Date(b.data_pedido).getTime() : 0;
      return db - da;
    });
    if (validationTab === "all") {
      return sorted.slice(0, 500);
    }
    const twoMonthsAgo = Date.now() - 1000 * 60 * 60 * 24 * 60;
    return sorted.filter((o: any) => {
      const t = o.data_pedido ? new Date(o.data_pedido).getTime() : 0;
      return t >= twoMonthsAgo;
    });
  })();

  const tablePaged = tableFiltered.slice(tablePage * PAGE_SIZE, (tablePage + 1) * PAGE_SIZE);
  const tableTotalPages = Math.max(1, Math.ceil(tableFiltered.length / PAGE_SIZE));
  const tablePagedValidationKey = tablePaged.map((o) => (o.numero_pedido ?? "").toString().trim()).filter(Boolean).join("|");

  useEffect(() => {
    if (!accessReady || !user || !tablePagedValidationKey) return;
    const nums = Array.from(new Set(tablePagedValidationKey.split("|").filter(Boolean)));
    if (nums.length === 0) return;
    let cancel = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("sales_validations" as any)
          .select("numero_pedido,validated_by_email,validated_by_name,validated_at")
          .in("numero_pedido", nums);
        if (error) throw error;
        if (cancel) return;
        setValidations((prev) => {
          const m = new Map(prev);
          ((data || []) as unknown as SalesValidationRow[]).forEach((r) => m.set((r.numero_pedido ?? "").toString().trim(), { by_name: r.validated_by_name, by_email: r.validated_by_email, at: r.validated_at }));
          return m;
        });
      } catch (e) {
        console.warn("[validations table paged]", e);
      }
    })();
    return () => { cancel = true; };
  }, [accessReady, user, tablePagedValidationKey]);

  return (
    <div className="min-w-0 bg-background">
      <main className="min-w-0 w-full overflow-x-hidden p-3 sm:p-6 lg:p-8">
        <AnimatedPage>
          <DashboardHeader title="Dashboard & Relatórios" subtitle="Visão geral e relatórios de vendas" />

          <div className="flex flex-wrap items-center gap-4 mb-6">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-muted-foreground" />
              <Input type="date" value={format(dateFrom, "yyyy-MM-dd")} onChange={e => setDateFrom(new Date(e.target.value))} className="w-36 text-sm h-9" />
              <span className="text-muted-foreground">até</span>
              <Input type="date" value={format(dateTo, "yyyy-MM-dd")} onChange={e => setDateTo(new Date(e.target.value))} className="w-36 text-sm h-9" />
            </div>

            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-[160px] h-9">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os Status</SelectItem>
                {allStatuses.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>

            <Select value={filterVendedora} onValueChange={setFilterVendedora}>
              <SelectTrigger className="w-[180px] h-9">
                <SelectValue placeholder="Vendedora" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as Vendedoras</SelectItem>
                {activeVendedoras.map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}
              </SelectContent>
            </Select>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input 
                value={searchTerm} 
                onChange={e => setSearchTerm(e.target.value)} 
                placeholder="Buscar por cliente, NF, SKU..." 
                className="pl-9 h-9"
              />
            </div>
            
            <Button onClick={() => (canUpload && (sheetUrl || localStorage.getItem(SHEETS_URL_KEY))) ? syncFromSheet(false) : loadAllData(true)} disabled={sheetSyncing || syncing} variant="outline" size="sm" className="h-9 gap-2">
              <RefreshCw className={cn("w-4 h-4", sheetSyncing && "animate-spin")} />
              Atualizar
            </Button>
          </div>

          <div className="mb-8">
            <SalesDashboard data={filtered} comparisonData={comparisonFiltered} hideFilters={true} goals={sellerGoals} dateFrom={dateFromStr} dateTo={dateToStr} />
          </div>

          {canAudit && (
            <div className="mb-8">
              <SalesReconciliation dateFrom={dateFromStr} dateTo={dateToStr} />
            </div>
          )}

          <div className="mt-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <FileText className="w-5 h-5 text-primary" />
                Pedidos e Notas Fiscais
              </h2>
              
              <div className="flex gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input 
                    value={tableSearch} 
                    onChange={e => { setTableSearch(e.target.value); setTablePage(0); }} 
                    placeholder="Buscar na tabela..." 
                    className="pl-9 h-9 w-64 text-sm"
                  />
                </div>
                <Select value={validationTab} onValueChange={(v: any) => { setValidationTab(v); setTablePage(0); }}>
                  <SelectTrigger className="w-[180px] h-9">
                    <SelectValue placeholder="Validação" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os Pedidos</SelectItem>
                    <SelectItem value="pending">Pendentes de Validação</SelectItem>
                    <SelectItem value="validated">Validados</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-secondary/50 border-b border-border">
                    <tr>
                      <th className="text-left px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Data/Hora</th>
                      <th className="text-left px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">NF / Pedido</th>
                      <th className="text-left px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Magento</th>
                      <th className="text-left px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Vendedora</th>
                      <th className="text-left px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Cliente</th>
                      <th className="text-left px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Status</th>
                      <th className="text-right px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Total</th>
                      <th className="text-center px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Validação</th>
                      <th className="text-center px-4 py-3 font-mono text-[10px] uppercase text-muted-foreground">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tablePaged.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground italic">
                          Nenhum pedido encontrado.
                        </td>
                      </tr>
                    ) : tablePaged.map((row: any) => {
                      const reqParc = (row.requisicao_parceiro || "").toString().trim();
                      const mInfo = reqParc ? magentoInfo.get(reqParc) : undefined;
                      const isTeleVendas = (row.categoria || "").toString().trim().toLowerCase() === "tele vendas";
                      const neutral = NEUTRAL_SELLERS.includes((row.vendedora || "").toString().trim().toLowerCase());
                      const hasCoupon = isTeleVendas && !neutral && !!mInfo?.coupon_code;
                      const hasNote = isTeleVendas && !neutral && !!mInfo?.customer_note;
                      const refeito = canAudit ? refeitos.get((row.numero_pedido ?? "").toString().trim()) : undefined;
                      const siteSeller = (isSiteOrderWithSeller(row, mInfo?.platform) && (canAudit || isTeleVendas)) || !!refeito;
                      const pulledFromMagento = siteSeller;
                      const needsValidation = siteSeller || hasCoupon || hasNote;
                      const key = (row.numero_pedido ?? "").toString().trim();
                      const validation = key ? validations.get(key) : undefined;
                      const isValidated = !!validation;

                      return (
                        <tr key={row.id || row.numero_pedido} className={cn("border-b border-border/50 hover:bg-secondary/30", needsValidation && !isValidated ? "bg-yellow-500/5 hover:bg-yellow-500/10" : "")}>
                          <td className="px-4 py-2 font-mono text-muted-foreground whitespace-nowrap">
                            {row.data_pedido ? format(new Date(row.data_pedido), "dd/MM/yyyy") : "—"}
                          </td>
                          <td className="px-4 py-2 font-mono text-primary font-bold">
                            {String(row.numero_pedido || "").startsWith("SHEET-") ? (
                              <span className="text-muted-foreground font-semibold" title={`Linha da planilha sem número de NF (identificador interno: ${row.numero_pedido})`}>Sem NF</span>
                            ) : (row.numero_pedido || "—")}
                          </td>
                          <td className="px-4 py-2 font-mono text-accent">
                            {row.requisicao_parceiro || "—"}
                            {mInfo?.coupon_code && (
                              <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] bg-green-500/10 text-green-500 border border-green-500/20" title={`Cupom: ${mInfo.coupon_code}`}>
                                Cupom
                              </span>
                            )}
                            {mInfo?.customer_note && (
                              <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] bg-blue-500/10 text-blue-500 border border-blue-500/20" title="Possui observação do cliente">
                                Obs
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2">
                            <span className={cn((pulledFromMagento || siteSeller) && "text-yellow-600 dark:text-yellow-400 font-bold")}>
                              {row.vendedora || "—"}
                            </span>
                            {refeito && (
                              <div className="mt-1.5 rounded bg-destructive/10 px-2 py-1.5 text-xs leading-snug text-destructive">
                                <b>Refeita após cancelamento do site:</b>
                                {refeito.cancelados.map((c) => (
                                  <div key={c.numero_pedido}>NF {c.numero_pedido} {c.status} · {c.data.split("-").reverse().join("/")} · {c.vendedor || "—"}{c.requisicao_parceiro ? ` · Magento ${c.requisicao_parceiro}` : ""} · {formatCurrencyShort(c.valor)}</div>
                                ))}
                              </div>
                            )}
                            {siteSeller && !refeito && !isValidated && (
                              <span className="ml-1.5 inline-flex items-center gap-1 rounded bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive" title="Pedido do site em nome de vendedor: confira se não foi puxado indevidamente">
                                <AlertTriangle className="w-3 h-3" /> Verificar
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 truncate max-w-[200px]" title={row.nome_cliente || row.cliente}>
                            {row.nome_cliente || row.cliente || "—"}
                          </td>
                          <td className="px-4 py-2">
                            <span className="text-xs">{row.status || "—"}</span>
                          </td>
                          <td className="px-4 py-2 text-right font-mono font-bold">
                            {formatCurrencyShort(row.valor_sem_frete ?? row.valor_total ?? 0)}
                          </td>
                          <td className="px-4 py-2 text-center">
                            {isValidated ? (
                              <div className="flex flex-col items-center">
                                <CheckCircle className="w-4 h-4 text-emerald-500 mb-0.5" />
                                <span className="text-[9px] text-muted-foreground truncate w-20" title={validation.by_name || validation.by_email || ""}>
                                  {validation.by_name?.split(" ")[0] || "Validado"}
                                </span>
                                {canAudit && (
                                  <button
                                    className="mt-0.5 text-[11px] underline text-destructive hover:opacity-80"
                                    title="Desfazer a validação e voltar para pendente"
                                    onClick={() => handleUnvalidate(key)}
                                  >
                                    Desfazer
                                  </button>
                                )}
                              </div>
                            ) : needsValidation && !canAudit ? (
                              <span className="text-[10px] text-yellow-600" title="Aguardando validação do administrador">Aguardando admin</span>
                            ) : needsValidation ? (
                              <Button 
                                variant="outline" 
                                size="sm" 
                                className="h-7 text-[10px] bg-yellow-500/10 text-yellow-600 border-yellow-500/30 hover:bg-yellow-500/20"
                                onClick={() => handleValidate(key)}
                              >
                                Validar
                              </Button>
                            ) : (
                              <span className="text-[10px] text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-center">
                            <Button variant="ghost" size="sm" onClick={() => (refeito ? setAuditNf((row.numero_pedido ?? "").toString().trim()) : setSaleDetail(row))}>
                              Detalhes
                            </Button>
                            {refeito && (
                              <button className="block mx-auto mt-0.5 text-[11px] underline text-muted-foreground" onClick={() => setSaleDetail(row)}>detalhe padrão</button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {tableTotalPages > 1 && (
                <div className="flex items-center justify-between p-4 border-t border-border bg-secondary/20">
                  <span className="text-xs font-mono text-muted-foreground">
                    Página {tablePage + 1} de {tableTotalPages} ({tableFiltered.length} registros)
                  </span>
                  <div className="flex gap-2">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setTablePage(p => Math.max(0, p - 1))}
                      disabled={tablePage === 0}
                    >
                      Anterior
                    </Button>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setTablePage(p => Math.min(tableTotalPages - 1, p + 1))}
                      disabled={tablePage >= tableTotalPages - 1}
                    >
                      Próxima
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <SaleDetailDialog sale={saleDetail} onClose={() => setSaleDetail(null)} />
          {canAudit && <PedidoAuditDialog open={!!auditNf} onOpenChange={(v) => { if (!v) setAuditNf(null); }} numero={auditNf} />}
        </AnimatedPage>
      </main>
    </div>
  );
};

export default RelatoriosPage;
