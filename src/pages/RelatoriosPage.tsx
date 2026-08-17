import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSync } from "@/contexts/SyncContext";
import { format, startOfMonth, endOfMonth } from "date-fns";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "@/integrations/supabase/client";
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useAuth } from "@/hooks/useAuth";
import { useAiTokens } from "@/hooks/useAiTokens";
import { useActivityLog } from "@/hooks/useActivityLog";
import {
  FileText, Upload, RefreshCw, Printer, Search, Users, DollarSign,
  TrendingUp, XCircle, RotateCcw, MapPin, Building2, ShoppingCart, BarChart3,
  Link2, FileSpreadsheet, Loader2, CheckCircle, CalendarIcon, Sparkles, Download, Target, Percent, Brain
} from "lucide-react";
import {
  Bar, BarChart, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid,
  PieChart, Pie, Cell, Legend, AreaChart, Area
} from "recharts";
import { toast } from "@/hooks/use-toast";
import { GoalGaugeBar } from "@/components/GoalGauge";
import { 
  sheetUrlToCsv, 
  fetchSheetData, 
  detectAmbiguousDateFormat, 
  parseSheetDate,
  AmbiguousDateFormat,
  dedupeSalesOrderUpserts,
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
const REL_SALES_SELECT = "id,numero_pedido,data_pedido,vendedora,cliente,nome_cliente,sku,descricao,quantidade,valor_unitario,valor_total,status,empresa,canal,cidade,estado,tipo_cliente,valor_frete,valor_sem_frete,icms_uf_destino,forma_pagto,categoria,matriz_filial,requisicao_parceiro,observacoes,tipo_frete";

// Date parsing utilities moved to @/lib/google-sheets


// Gradient card wrapper for KPIs
const GlowCard = ({ children, color = "primary", className = "", delay = 0 }: { children: React.ReactNode; color?: string; className?: string; delay?: number }) => (
  <AnimatedCard delay={delay} className={cn(
    "relative rounded-xl border border-border bg-card p-5 overflow-hidden group hover:border-primary/30 transition-all duration-300",
    className
  )}>
    <div className={cn("absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br", {
      "from-primary/5 to-transparent": color === "primary",
      "from-accent/5 to-transparent": color === "accent",
      "from-destructive/5 to-transparent": color === "destructive",
    })} />
    <div className="relative z-10">{children}</div>
  </AnimatedCard>
);

const RelatoriosPage = () => {
  const { canUpload, user, accessReady } = useAuth();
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

  // Load URL from system_settings on mount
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

  // Persist filters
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

  // AI Analysis
  const [aiAnalysis, setAiAnalysis] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [goalsAiAnalysis, setGoalsAiAnalysis] = useState("");
  const [goalsAiLoading, setGoalsAiLoading] = useState(false);
  const [coachAiResult, setCoachAiResult] = useState("");
  const [coachAiLoading, setCoachAiLoading] = useState(false);

  // AI niche/product context
  const [aiNicho, setAiNicho] = useState("");
  const [aiSiteUrl, setAiSiteUrl] = useState("");

  // AI comparison period (personalizado com datas)
  const YEARS = [2024, 2025, 2026];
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

  // Goals & Commissions
  const [sellerGoals, setSellerGoals] = useState<Array<{ vendedor: string; meta_valor: number; canal: string }>>([]);
  const [commissionRates, setCommissionRates] = useState<Array<{ vendedor: string; canal: string; percentual: number; pct_start: number; pct_media: number; pct_top: number; pct_bonus: number }>>([]);

  // Vendedor detail
  const [vendedorDetail, setVendedorDetail] = useState<string | null>(null);
  const [saleDetail, setSaleDetail] = useState<SalesOrder | null>(null);

  const loadAllData = useCallback(async (_force = false) => {
    if (!_force) {
      try {
        const cached = await getJsonCache<SalesOrder[]>(RELATORIOS_CACHE_KEY);
        const cachedTs = await getCacheString(RELATORIOS_CACHE_TS_KEY);
        if (cached && cachedTs) {
          if (allData.length === 0) {
            setAllData(cached);
            setVendedoras([...new Set(cached.map(d => d.vendedora).filter(Boolean))] as string[]);
            setLastUpdated(new Date(Number(cachedTs)));
          }
          return;
        }
      } catch { /* cache corrupted */ }
    }

    startSync("Sincronizando relatórios");
    try {
      const allRows: SalesOrder[] = [];
      let from = 0;
      const batchSize = 1000;
      let batchCount = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select(REL_SALES_SELECT).range(from, from + batchSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...(data as SalesOrder[]));
        from += batchSize;
        batchCount++;
        updateProgress(Math.min(90, batchCount * 20), allRows.length);
        if (data.length < batchSize) break;
      }
      const filtered = filterSales(allRows);
      const nowTs = Date.now();
      setAllData(filtered);
      setVendedoras([...new Set(filtered.map(d => d.vendedora).filter(Boolean))] as string[]);
      setLastUpdated(new Date(nowTs));
      try {
        setJsonCache(RELATORIOS_CACHE_KEY, filtered);
        setCacheString(RELATORIOS_CACHE_TS_KEY, String(nowTs));
      } catch {
        try { removeCacheKey(RELATORIOS_CACHE_KEY); removeCacheKey(RELATORIOS_CACHE_TS_KEY); } catch {}
      }
    } catch (err) {
      console.error(err);
    } finally {
      endSync();
    }
  }, [allData.length, filterSales, startSync, updateProgress, endSync]);

  const backgroundRefreshRelatorios = useCallback(async () => {
    startSync("Atualizando relatórios");
    try {
      const allRows: SalesOrder[] = [];
      let from = 0;
      let batchCount = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select(REL_SALES_SELECT).range(from, from + 999);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...(data as SalesOrder[]));
        from += 1000;
        batchCount++;
        updateProgress(Math.min(90, batchCount * 20), allRows.length);
        if (data.length < 1000) break;
      }
      const filtered = filterSales(allRows);
      const nowTs = Date.now();
      setAllData(filtered);
      setVendedoras([...new Set(filtered.map(d => d.vendedora).filter(Boolean))] as string[]);
      setLastUpdated(new Date(nowTs));
      try {
        setJsonCache(RELATORIOS_CACHE_KEY, filtered);
        setCacheString(RELATORIOS_CACHE_TS_KEY, String(nowTs));
      } catch {}
    } catch (err) {
      console.error("[bg-sync-rel]", err);
    } finally {
      endSync();
    }
  }, [filterSales, startSync, updateProgress, endSync]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadAllData(false); }, []);

  useEffect(() => {
    const hydrateLatestCache = () => void loadAllData(false);

    window.addEventListener("nexus:sales-cache-updated", hydrateLatestCache);
    return () => window.removeEventListener("nexus:sales-cache-updated", hydrateLatestCache);
  }, [loadAllData]);

  // Load goals & commissions based on date range
  useEffect(() => {
    const loadGoalsComm = async () => {
      const month = dateFrom.getMonth() + 1;
      const year = dateFrom.getFullYear();
      const [goalsRes, commRes] = await Promise.all([
        supabase.from("seller_goals").select("vendedor, meta_valor, canal").eq("mes", month).eq("ano", year),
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
      // First pass: map all rows
      const rawMapped = rows.map((r, idx) => {
        const parsedDate = parseSheetDate(r.data, detectedDateFormat);
        if (!parsedDate) return null;

        // Stable fallback ID (no index, no value) so re-syncs upsert to the same row
        // even when the sheet is reordered or values are edited.
        const fallbackId = `SHEET-${parsedDate}-${(r.cliente || "").slice(0, 20)}-${(r.representante || "").slice(0, 15)}-${(r.empresa || "").slice(0, 10)}`;
        const numeroPedido = normalizeSheetIdentifier(r.nota) || fallbackId;

        return {
          numero_pedido: numeroPedido,
          data_pedido: parsedDate,
          vendedora: r.representante || "", cliente: r.cliente || "", sku: r.sku || "", descricao: r.descricao || "",
          quantidade: r.quantidade || 1, valor_unitario: r.valorUnitario || r.valorSemFrete || r.valorItens || 0,
          valor_total: r.valorSemFrete || r.valorItens || 0, valor_sem_frete: r.valorSemFrete || r.valorItens || 0,
          status: r.status || "Faturada", empresa: r.empresa || "", canal: r.canal || "",
          cidade: r.cidade || "", estado: r.estado || "", tipo_cliente: r.tipoCliente || "",
          valor_frete: r.valorFrete || 0, icms_uf_destino: r.icmsUfDestino || 0,
          forma_pagto: r.formaPagto || "", categoria: r.categoria || "", matriz_filial: r.matrizFilial || "",
          tipo_frete: r.tipoFrete || "",
          requisicao_parceiro: (r.requisicaoParceiro || "").toString().trim().replace(/^"|"$/g, "") || null,
          nome_cliente: (r.nomeCliente || "").toString().trim() || null,
        };
      }).filter((r): r is NonNullable<typeof r> => !!r).filter(r => r.numero_pedido);

      const uniqueMapped = dedupeSalesOrderUpserts(rawMapped);

      // Aggregate: for duplicate numero_pedido, keep max valor_frete and first non-empty tipo_frete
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

      // Apply aggregated frete values back to each row
      const mapped = uniqueMapped.map(r => {
        const agg = freightByNf.get(r.numero_pedido);
        return agg ? { ...r, valor_frete: agg.valor_frete, tipo_frete: agg.tipo_frete } : r;
      });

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

  const handleSaveSheetUrl = () => {
    localStorage.setItem(SHEETS_URL_KEY, sheetUrl);
    localStorage.setItem(SHEETS_GID_KEY, sheetGid);
    void syncFromSheet(false);
  };

  // Listen for global "Atualizar Tudo" requests + auto-sync completion
  useEffect(() => {
    const handler = () => { void syncFromSheet(true); };
    window.addEventListener("nexus:request-sales-sync", handler);
    window.addEventListener("nexus:system-sync-completed", handler);
    return () => {
      window.removeEventListener("nexus:request-sales-sync", handler);
      window.removeEventListener("nexus:system-sync-completed", handler);
    };
  }, [syncFromSheet]);

  // Removed auto-sync interval — data only refreshes on manual action


  const dateFromStr = format(dateFrom, "yyyy-MM-dd");
  const dateToStr = format(dateTo, "yyyy-MM-dd");

  const periodFiltered = allData.filter(d => {
    const date = d.data_pedido;
    if (!date) return false;
    const dateStr = date.substring(0, 10);
    if (dateStr < dateFromStr || dateStr > dateToStr) return false;
    if (d.categoria === "Interna") return false;
    return true;
  });

  const activeVendedoras = [...new Set(periodFiltered.map(d => d.vendedora).filter(Boolean))].sort();

  useEffect(() => {
    if (filterVendedora !== "all" && !activeVendedoras.includes(filterVendedora)) setFilterVendedora("all");
  }, [activeVendedoras, filterVendedora]);

  const filtered = periodFiltered.filter(d => {
    if (filterStatus !== "all" && d.status !== filterStatus) return false;
    if (filterVendedora !== "all" && d.vendedora !== filterVendedora) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      if (!(d.vendedora?.toLowerCase().includes(q) || d.cliente?.toLowerCase().includes(q) || (d as any).nome_cliente?.toLowerCase?.().includes(q) || d.numero_pedido?.toLowerCase().includes(q) || d.sku?.toLowerCase().includes(q))) return false;
    }
    return true;
  });

  // Client recurrence stats — count total historical NFs per cliente code (across all loaded data)
  const clientStats = useMemo(() => {
    const map = new Map<string, { total: number; faturadas: number; totalValor: number }>();
    for (const d of allData) {
      const k = (d.cliente || "").trim();
      if (!k) continue;
      const s = map.get(k) || { total: 0, faturadas: 0, totalValor: 0 };
      s.total += 1;
      if (d.status === "Faturada") { s.faturadas += 1; s.totalValor += (d.valor_sem_frete || d.valor_total || 0); }
      map.set(k, s);
    }
    return map;
  }, [allData]);

  // Map de dados do Magento (coupon_code / customer_note) por requisicao_parceiro para destacar linhas
  const [magentoInfo, setMagentoInfo] = useState<Map<string, { coupon_code: string | null; customer_note: string | null }>>(new Map());
  useEffect(() => {
    const ids = Array.from(new Set(allData.map((d: any) => (d.requisicao_parceiro || "").toString().trim()).filter(Boolean)));
    if (ids.length === 0) { setMagentoInfo(new Map()); return; }
    let cancel = false;
    (async () => {
      try {
        const { data } = await supabase
          .from("magento_orders")
          .select("increment_id,magento_order_id,coupon_code,customer_note")
          .or(`increment_id.in.(${ids.map(i => `"${i}"`).join(",")}),magento_order_id.in.(${ids.map(i => `"${i}"`).join(",")})`);
        if (cancel) return;
        const m = new Map<string, any>();
        (data || []).forEach((r: any) => {
          if (r.increment_id) m.set(r.increment_id, { coupon_code: r.coupon_code, customer_note: r.customer_note });
          if (r.magento_order_id) m.set(r.magento_order_id, { coupon_code: r.coupon_code, customer_note: r.customer_note });
        });
        setMagentoInfo(m);
      } catch (e) { console.warn("[magento-info]", e); }
    })();
    return () => { cancel = true; };
  }, [allData]);

  // Validações de linha (amarela → verde). Chave: numero_pedido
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


  // Analytics
  const totalFaturada = filtered.filter(d => d.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
  const totalCancelada = filtered.filter(d => d.status === "Cancelada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
  const totalDevolvida = filtered.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
  const totalCalculada = filtered.filter(d => d.status === "Calculada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
  const totalGeral = totalFaturada + totalCancelada + totalDevolvida + totalCalculada;
  const totalVendas = totalFaturada; // Baseado no total da venda (Faturada) que já desconta cancelamentos e devoluções nos processos anteriores
  const numClientes = new Set(filtered.map(d => d.numero_pedido).filter(Boolean)).size;

  const vendasFiltered = filtered.filter(d => !["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status));

  const byEmpresa = Object.entries(vendasFiltered.reduce((acc, d) => { const k = d.empresa || "N/A"; acc[k] = (acc[k] || 0) + (d.valor_sem_frete || d.valor_total || 0); return acc; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  const byTipoCliente = Object.entries(vendasFiltered.reduce((acc, d) => { const k = d.tipo_cliente || "N/A"; acc[k] = (acc[k] || 0) + (d.valor_sem_frete || d.valor_total || 0); return acc; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  const byVendedora = Object.entries(vendasFiltered.filter(d => d.status === "Faturada").reduce((acc, d) => { const k = d.vendedora || "N/A"; acc[k] = (acc[k] || 0) + (d.valor_sem_frete || 0); return acc; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value }));
  const byCanal = Object.entries(vendasFiltered.filter(d => d.status === "Faturada" && d.categoria && d.categoria.trim() !== "" && d.categoria !== "Interna").reduce((acc, d) => { acc[d.categoria!] = (acc[d.categoria!] || 0) + (d.valor_sem_frete || 0); return acc; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  const byDia = Object.entries(vendasFiltered.reduce((acc, d) => { const day = parseInt(d.data_pedido?.substring(8, 10) || "0"); if (day === 0) return acc; acc[day] = (acc[day] || 0) + (d.valor_sem_frete || d.valor_total || 0); return acc; }, {} as Record<number, number>)).sort((a, b) => Number(a[0]) - Number(b[0])).map(([day, value]) => ({ day: `${day}`, value }));
  const byFormaPagto = Object.entries(filtered.reduce((acc, d) => { const k = d.forma_pagto || "N/A"; acc[k] = (acc[k] || 0) + (d.valor_sem_frete || d.valor_total || 0); return acc; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  const byCategoria = Object.entries(filtered.reduce((acc, d) => { const k = d.categoria || "N/A"; acc[k] = (acc[k] || 0) + (d.valor_sem_frete || d.valor_total || 0); return acc; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  const byCidade = Object.entries(vendasFiltered.reduce((acc, d) => { const k = d.cidade || "N/A"; acc[k] = (acc[k] || 0) + (d.valor_sem_frete || d.valor_total || 0); return acc; }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, value]) => ({ name, value }));
  const byUF = Object.entries(vendasFiltered.reduce((acc, d) => { const k = d.estado || "N/A"; if (!acc[k]) acc[k] = { valor: 0, icms: 0 }; acc[k].valor += d.valor_sem_frete || d.valor_total || 0; acc[k].icms += d.icms_uf_destino || 0; return acc; }, {} as Record<string, { valor: number; icms: number }>)).sort((a, b) => b[1].valor - a[1].valor).map(([uf, data]) => ({ uf, ...data }));

  // Vendedor x Canal cross table
  const vendedorByCanalData = useMemo(() => {
    const map: Record<string, Record<string, number>> = {};
    const f = vendasFiltered.filter(d => d.status === "Faturada" && d.categoria && d.categoria.trim() !== "" && d.categoria !== "Interna");
    f.forEach(d => {
      const vend = d.vendedora || "N/A";
      const canal = d.categoria!;
      if (!map[vend]) map[vend] = {};
      map[vend][canal] = (map[vend][canal] || 0) + (d.valor_sem_frete || 0);
    });
    const allCanais = [...new Set(f.map(d => d.categoria!))].sort();
    const rows = Object.entries(map)
      .map(([vendedor, canais]) => ({ vendedor, total: Object.values(canais).reduce((a, b) => a + b, 0), ...canais }))
      .sort((a, b) => b.total - a.total);
    return { rows, canais: allCanais };
  }, [vendasFiltered]);

  // Vendedor detail: sectors (categoria) + daily + platform (canal) breakdown
  const vendedorDetailData = useMemo(() => {
    if (!vendedorDetail) return null;
    const sales = vendasFiltered.filter(d => d.vendedora === vendedorDetail);
    const bySector: Record<string, number> = {};
    const byPlatform: Record<string, number> = {};
    const byDay: Record<number, number> = {};
    sales.forEach(d => {
      const sector = d.categoria || "Sem setor";
      bySector[sector] = (bySector[sector] || 0) + (d.valor_sem_frete || d.valor_total || 0);
      const platform = d.canal || "Sem canal";
      byPlatform[platform] = (byPlatform[platform] || 0) + (d.valor_sem_frete || d.valor_total || 0);
      const day = parseInt(d.data_pedido?.substring(8, 10) || "0");
      if (day > 0) byDay[day] = (byDay[day] || 0) + (d.valor_sem_frete || d.valor_total || 0);
    });
    return {
      sectors: Object.entries(bySector).sort(([,a],[,b]) => b - a).map(([name, value]) => ({ name, value })),
      platforms: Object.entries(byPlatform).sort(([,a],[,b]) => b - a).map(([name, value]) => ({ name, value })),
      daily: Object.entries(byDay).sort(([a],[b]) => Number(a) - Number(b)).map(([day, value]) => ({ day: `${day}`, value })),
      total: sales.reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0),
      count: sales.length,
    };
  }, [vendedorDetail, vendasFiltered]);

  const cancDevByDate = Object.entries(
    filtered.filter(d => ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((acc, d) => {
      const date = d.data_pedido?.substring(0, 10) || "N/A";
      if (!acc[date]) acc[date] = { cancelada: 0, devolvida: 0, total: 0 };
      if (d.status === "Cancelada") acc[date].cancelada += d.valor_sem_frete || d.valor_total || 0;
      else acc[date].devolvida += d.valor_sem_frete || d.valor_total || 0;
      acc[date].total = acc[date].cancelada + acc[date].devolvida;
      return acc;
    }, {} as Record<string, { cancelada: number; devolvida: number; total: number }>)
  ).sort((a, b) => a[0].localeCompare(b[0]));

  // Status by day (for colored area chart)
  const statusByDay = useMemo(() => {
    const map: Record<number, Record<string, number>> = {};
    filtered.forEach(d => {
      const day = parseInt(d.data_pedido?.substring(8, 10) || "0");
      if (day === 0) return;
      if (!map[day]) map[day] = {};
      const status = d.status || "N/A";
      map[day][status] = (map[day][status] || 0) + (d.valor_sem_frete || d.valor_total || 0);
    });
    const allSt = [...new Set(filtered.map(d => d.status || "N/A"))];
    return Object.entries(map)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([day, statuses]) => ({ day: `${day}`, ...allSt.reduce((acc, s) => { acc[s] = statuses[s] || 0; return acc; }, {} as Record<string, number>) }));
  }, [filtered]);

  const statusByMonth = (() => {
    const map: Record<string, Record<string, number>> = {};
    filtered.forEach(d => {
      const monthIdx = parseInt(d.data_pedido?.substring(5, 7) || "0") - 1;
      if (monthIdx < 0 || monthIdx > 11) return;
      const month = MONTHS[monthIdx];
      if (!map[month]) map[month] = {};
      const status = d.status || "N/A";
      map[month][status] = (map[month][status] || 0) + (d.valor_sem_frete || d.valor_total || 0);
    });
    const allSt = [...new Set(filtered.map(d => d.status || "N/A"))];
    return Object.entries(map).map(([month, statuses]) => ({ month, ...allSt.reduce((acc, s) => { acc[s] = statuses[s] || 0; return acc; }, {} as Record<string, number>) }));
  })();
  const allStatuses = [...new Set(filtered.map(d => d.status || "N/A"))];
  const STATUS_COLORS: Record<string, string> = { "Faturada": "hsl(var(--accent))", "Cancelada": "hsl(var(--destructive))", "Devolvida": "hsl(45 80% 55%)", "Dev. Integ.": "hsl(280 60% 55%)", "Dev. Parc.": "hsl(200 70% 50%)", "Calculada": "hsl(var(--primary))" };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const XLSX = await import("xlsx");
      const ab = await file.arrayBuffer();
      const wb = XLSX.read(ab, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      const parseDate = (val: unknown): string | null => {
        if (!val) return null;
        if (typeof val === "number") return new Date((val - 25569) * 86400000).toISOString().substring(0, 10);
        const s = String(val).trim();
        if (!s) return null;
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
        if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) { const [dd, mm, yyyy] = s.split("/"); return `${yyyy}-${mm}-${dd}`; }
        const parsed = new Date(s);
        return isNaN(parsed.getTime()) ? null : parsed.toISOString().substring(0, 10);
      };
      const mapped = rows.map((r) => {
        const parsedDate = parseDate(r["DATA"] || r["data_pedido"] || r["Data"]);
        if (!parsedDate) return null;

        return {
          numero_pedido: String(r["PEDIDO"] || r["numero_pedido"] || r["Pedido"] || r["NF"] || r["Número"] || ""),
          data_pedido: parsedDate,
          vendedora: String(r["VENDEDORA"] || r["vendedora"] || r["Vendedora"] || r["VENDEDOR"] || r["Vendedor"] || r["Representante"] || ""),
          cliente: String(r["CLIENTE"] || r["cliente"] || r["Cliente"] || ""),
          sku: String(r["SKU"] || r["sku"] || r["CDITEM"] || ""), descricao: String(r["DESCRICAO"] || r["descricao"] || r["Descrição"] || ""),
          quantidade: Number(r["QTD"] || r["quantidade"] || 1), valor_unitario: Number(r["VALOR_UNIT"] || r["valor_unitario"] || 0),
          valor_total: Number(r["VALOR_TOTAL"] || r["valor_total"] || 0), status: String(r["STATUS"] || r["status"] || "Faturada"),
          empresa: String(r["EMPRESA"] || r["empresa"] || ""), canal: String(r["CANAL"] || r["canal"] || ""),
          cidade: String(r["CIDADE"] || r["cidade"] || ""), estado: String(r["ESTADO"] || r["estado"] || r["UF"] || ""),
          tipo_cliente: String(r["TIPO"] || r["tipo_cliente"] || ""),
          valor_frete: Number(r["FRETE"] || r["valor_frete"] || 0),
          valor_sem_frete: Number(r["VALOR_S_FRETE"] || r["valor_sem_frete"] || r["VALOR_TOTAL"] || 0),
          icms_uf_destino: Number(r["ICMS_UF"] || r["icms_uf_destino"] || 0),
          observacoes: r["OBS"] ? String(r["OBS"]) : null,
        };
      }).filter((r): r is NonNullable<typeof r> => !!r).filter(r => r.numero_pedido);
      const batchSize = 200;
      for (let i = 0; i < mapped.length; i += batchSize) {
        const { error } = await supabase.from("sales_orders").insert(mapped.slice(i, i + batchSize));
        if (error) throw error;
      }
      toast({ title: "Upload concluído", description: `${mapped.length} registros importados.` });
      await loadAllData(true);
    } catch (err: unknown) { toast({ title: "Erro no upload", description: String(err), variant: "destructive" }); }
    finally { setUploading(false); if (fileInputRef.current) fileInputRef.current.value = ""; }
  };

  // ---- AI Analysis ----
  const periodLabel = `${format(dateFrom, "dd/MM/yyyy")} a ${format(dateTo, "dd/MM/yyyy")}`;

  const handleAiAnalysis = useCallback(async () => {
    const canProceed = await consumeToken();
    if (!canProceed) return;
    logAction("ai_report", "Análise IA de Vendas", "/relatorios");
    setAiLoading(true);
    setAiAnalysis("");
    try {
      const currentPeriod = {
        periodo: periodLabel, faturada: totalFaturada, cancelada: totalCancelada,
        devolvida: totalDevolvida, vendas_liquido: totalVendas, num_pedidos: numClientes,
        por_vendedor: byVendedora.slice(0, 10), por_empresa: byEmpresa, por_canal: byCanal, por_tipo_cliente: byTipoCliente,
        por_forma_pagamento: byFormaPagto, por_categoria: byCategoria, por_cidade: byCidade.slice(0, 10), vendas_por_dia: byDia,
        por_estado_uf: byUF.slice(0, 10),
        ticket_medio: numClientes > 0 ? totalVendas / numClientes : 0,
      };

      // Build comparison period from user-selected date range
      const compStart = compareFrom <= compareTo ? compareFrom : compareTo;
      const compEnd = compareFrom <= compareTo ? compareTo : compareFrom;
      const compFromStr = format(compStart, "yyyy-MM-dd");
      const compToStr = format(compEnd, "yyyy-MM-dd");
      const prevFiltered = allData.filter(d => {
        const date = d.data_pedido?.substring(0, 10);
        if (!date || date < compFromStr || date > compToStr) return false;
        if (d.categoria === "Interna") return false;
        return true;
      });
      const prevFat = prevFiltered.filter(d => d.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const prevCanc = prevFiltered.filter(d => d.status === "Cancelada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const prevDev = prevFiltered.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const prevPedidos = new Set(prevFiltered.map(d => d.numero_pedido).filter(Boolean)).size;
      const prevVendasF = prevFiltered.filter(d => !["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status));
      const prevByVendedor = Object.entries(
        prevVendasF.reduce((acc, d) => { const k = d.vendedora || "N/A"; acc[k] = (acc[k] || 0) + (d.valor_sem_frete || d.valor_total || 0); return acc; }, {} as Record<string, number>)
      ).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value }));
      const previousPeriod = { periodo: `${format(compStart, "dd/MM/yyyy")} a ${format(compEnd, "dd/MM/yyyy")}`, faturada: prevFat, cancelada: prevCanc, devolvida: prevDev, vendas_liquido: prevFat + prevCanc, num_pedidos: prevPedidos, por_vendedor: prevByVendedor };

      // Fetch Google Feed products if niche context is provided
      let feedProducts: any[] = [];
      if (aiNicho.trim() || aiSiteUrl.trim()) {
        const { data: feedData } = await supabase.from("google_feed_products").select("title, price, sale_price, availability, product_type, brand, link").limit(200);
        if (feedData) feedProducts = feedData;
      }

      const { data, error } = await supabase.functions.invoke("analyze-sales", {
        method: "POST",
        body: { currentPeriod, previousPeriod, periodLabel, nicho: aiNicho.trim(), siteUrl: aiSiteUrl.trim(), feedProducts: feedProducts.length > 0 ? feedProducts : undefined },
      });
      if (error) throw error;
      const resp = data; // In case of standard invoke, it might return the response body directly or an error.
      // However, supabase.functions.invoke doesn't support streaming easily like fetch does.
      // If the function is intended to stream, we might need to keep fetch but use the correct URL and headers.
      // Let's re-evaluate if we can use fetch with the dynamically injected values.
      
      const session = (await supabase.auth.getSession()).data.session;
      const response = await fetch(`${SUPABASE_URL}/functions/v1/analyze-sales`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json", 
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          ...(session?.access_token && { "X-Client-Info": "supabase-js", "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify({ currentPeriod, previousPeriod, periodLabel, nicho: aiNicho.trim(), siteUrl: aiSiteUrl.trim(), feedProducts: feedProducts.length > 0 ? feedProducts : undefined }),
      });
      if (!response.ok) { const err = await response.json().catch(() => ({ error: "Erro" })); throw new Error(err.error || `Erro ${response.status}`); }
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Stream indisponível");
      const decoder = new TextDecoder();
      let textBuffer = "", fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });
        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "" || !line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") break;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) { fullText += content; setAiAnalysis(fullText); }
          } catch { /* partial */ }
        }
      }
    } catch (err: any) {
      console.error("AI analysis error:", err);
      toast({ title: "Erro na análise IA", description: err.message, variant: "destructive" });
    } finally { setAiLoading(false); }
  }, [allData, periodLabel, compareFrom, compareTo, totalFaturada, totalCancelada, totalDevolvida, totalVendas, numClientes, byVendedora, byEmpresa, byCanal, byTipoCliente]);

  // ---- AI Goals/HR Analysis ----
  const handleGoalsAiAnalysis = useCallback(async () => {
    const canProceed = await consumeToken();
    if (!canProceed) return;
    logAction("ai_report", "Análise IA de Metas/RH", "/relatorios");
    setGoalsAiLoading(true);
    setGoalsAiAnalysis("");
    try {
      const vendasF = filtered.filter(d => !["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status));
      const grouped = sellerGoals.reduce((acc, goal) => {
        if (!acc[goal.vendedor]) acc[goal.vendedor] = [];
        acc[goal.vendedor].push(goal);
        return acc;
      }, {} as Record<string, typeof sellerGoals>);

      const goalsData = Object.entries(grouped).map(([vendedor, goals]) => {
        const vendedorSales = vendasF.filter(d => d.vendedora === vendedor);
        const channels = goals.filter(g => (g.meta_valor || 0) > 0).map(goal => {
          const canalKey = (goal.canal || "").trim();
          const normalizedCanal = canalKey.toLowerCase();
          const canalSales = normalizedCanal
            ? vendedorSales.filter(d => (d.categoria || "").trim().toLowerCase() === normalizedCanal || (d.canal || "").trim().toLowerCase() === normalizedCanal)
            : vendedorSales;
          const faturado = canalSales.filter(d => d.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
          const realizado = faturado; // Líquido p/ comissão é o faturado conforme solicitado
          const meta = goal.meta_valor || 0;
          const pct = meta > 0 ? Math.round((realizado / meta) * 100) : 0;
          const comm = commissionRates.find(c => c.vendedor === vendedor && (c.canal || "").trim().toLowerCase() === normalizedCanal)
            || commissionRates.find(c => c.vendedor === vendedor && !(c.canal || "").trim());
          const tiers = [
            { name: "Start", threshold: 60, rate: comm?.pct_start || 0 },
            { name: "Média", threshold: 80, rate: comm?.pct_media || 0 },
            { name: "Top", threshold: 100, rate: comm?.pct_top || 0 },
            { name: "Bônus", threshold: 101, rate: (comm?.pct_top || 0) + (comm?.pct_bonus || 0) },
          ].filter(t => t.rate > 0);
          let commPct = 0, tierName = "Abaixo do Start";
          for (let i = tiers.length - 1; i >= 0; i--) {
            if (pct >= tiers[i].threshold) { commPct = tiers[i].rate; tierName = tiers[i].name; break; }
          }
          return { canal: canalKey || "Geral", meta, realizado, atingimento_pct: pct, faixa: tierName, comissao_pct: commPct, comissao_valor: realizado * (commPct / 100) };
        });
        return { vendedor, canais: channels, total_realizado: vendedorSales.reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0) };
      });

      const session = (await supabase.auth.getSession()).data.session;
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/analyze-goals`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json", 
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          ...(session?.access_token && { "X-Client-Info": "supabase-js", "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify({ goalsData, periodLabel }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "Erro desconhecido" }));
        throw new Error(err.error || `Erro ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error("Stream indisponível");
      const decoder = new TextDecoder();
      let textBuffer = "", fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });
        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") break;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) { fullText += content; setGoalsAiAnalysis(fullText); }
          } catch { /* partial */ }
        }
      }
    } catch (err: any) {
      console.error("Goals AI analysis error:", err);
      toast({ title: "Erro na análise de metas", description: err.message, variant: "destructive" });
    } finally { setGoalsAiLoading(false); }
  }, [filtered, sellerGoals, commissionRates, periodLabel]);

  // ---- Coach IA de Vendas ----
  const handleCoachAi = useCallback(async () => {
    if (!aiNicho.trim()) {
      toast({ title: "Informe o nicho", description: "Digite o setor/nicho de vendas para gerar o guia.", variant: "destructive" });
      return;
    }
    const canProceed = await consumeToken();
    if (!canProceed) return;
    logAction("ai_report", "Coach IA de Vendas", "/relatorios");
    setCoachAiLoading(true);
    setCoachAiResult("");
    try {
      // Fetch feed products if available
      let feedProducts: any[] = [];
      const { data: feedData } = await supabase.from("google_feed_products").select("title, price, sale_price, availability, product_type, brand, link").limit(200);
      if (feedData) feedProducts = feedData;

      const session = (await supabase.auth.getSession()).data.session;
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/analyze-seller-pace`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json", 
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          ...(session?.access_token && { "X-Client-Info": "supabase-js", "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify({ nicho: aiNicho.trim(), feedProducts: feedProducts.length > 0 ? feedProducts : undefined }),
      });
      if (!resp.ok) { const err = await resp.json().catch(() => ({ error: "Erro" })); throw new Error(err.error || `Erro ${resp.status}`); }
      const reader = resp.body?.getReader();
      if (!reader) throw new Error("Stream indisponível");
      const decoder = new TextDecoder();
      let textBuffer = "", fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });
        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "" || !line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") break;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) { fullText += content; setCoachAiResult(fullText); }
          } catch { /* partial */ }
        }
      }
    } catch (err: any) {
      console.error("Coach AI error:", err);
      toast({ title: "Erro no Coach IA", description: err.message, variant: "destructive" });
    } finally { setCoachAiLoading(false); }
  }, [aiNicho, consumeToken, logAction]);

  const exportPdf = () => {
    logAction("pdf_export", "Relatório de Vendas PDF", "/relatorios");
    const aiHtml = aiAnalysis
      ? `<h3 style="margin-top:30px;border-top:2px solid #0ff;padding-top:15px">🤖 Análise Inteligente (IA)</h3><div style="white-space:pre-wrap;line-height:1.6">${aiAnalysis.replace(/\n/g, "<br>").replace(/#{1,3}\s/g, "<br><strong>").replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")}</div>`
      : "";
    const html = `<html><head><title>Relatório de Vendas</title>
    <style>
      body{font-family:'Segoe UI','Courier New',monospace;padding:30px;color:#222;font-size:11px;line-height:1.5}
      h1{font-size:18px;color:#0a0a0a;border-bottom:3px solid #00d4aa;padding-bottom:8px;margin-bottom:5px}
      h2{font-size:12px;color:#666;margin-bottom:20px}
      h3{font-size:13px;color:#333;margin-top:20px;margin-bottom:10px}
      table{width:100%;border-collapse:collapse;margin-bottom:15px}
      th,td{border:1px solid #ddd;padding:6px 8px;text-align:left;font-size:10px}
      th{background:linear-gradient(135deg,#f8f9fa,#e9ecef);font-size:9px;text-transform:uppercase;letter-spacing:0.5px;color:#555}
      .r{text-align:right}.g{color:#00a67d}.red{color:#d32f2f}.b{font-weight:bold}
      .highlight{background:#f0fdf4;font-weight:bold}
      .summary-box{display:inline-block;padding:15px 25px;border:2px solid #00d4aa;border-radius:8px;text-align:center;margin:10px 0}
      .summary-box .label{font-size:10px;text-transform:uppercase;color:#666;letter-spacing:1px}
      .summary-box .value{font-size:24px;font-weight:bold;color:#00a67d}
      @media print{button{display:none}}
    </style></head><body>
    <h1>📊 RELATÓRIO DE VENDAS</h1>
    <h2>Período: ${periodLabel} — Gerado em ${new Date().toLocaleDateString("pt-BR")} às ${new Date().toLocaleTimeString("pt-BR")}</h2>
    <div class="summary-box"><div class="label">Vendas Líquido</div><div class="value">${formatCurrency(totalVendas)}</div></div>
    <h3>Resumo por Status</h3>
    <table><tr><th>Status</th><th class="r">Valor S/Frete</th></tr>
    <tr><td>Faturada</td><td class="r g b">${formatCurrency(totalFaturada)}</td></tr>
    <tr><td>Cancelada</td><td class="r red">${formatCurrency(totalCancelada)}</td></tr>
    <tr><td>Devoluções</td><td class="r red">${formatCurrency(totalDevolvida)}</td></tr>
    <tr><td>Calculada</td><td class="r">${formatCurrency(totalCalculada)}</td></tr>
    <tr class="highlight"><td><strong>Total</strong></td><td class="r b">${formatCurrency(totalGeral)}</td></tr></table>
    <h3>Por Empresa</h3>
    <table><tr><th>Empresa</th><th class="r">Valor S/Frete</th></tr>
    ${byEmpresa.map(v => `<tr><td>${v.name}</td><td class="r">${formatCurrency(v.value)}</td></tr>`).join("")}</table>
    <h3>Por Vendedora</h3>
    <table><tr><th>Vendedora</th><th class="r">Valor S/Frete</th></tr>
    ${byVendedora.map(v => `<tr><td>${v.name}</td><td class="r">${formatCurrency(v.value)}</td></tr>`).join("")}</table>
    <h3>Por Canal</h3>
    <table><tr><th>Canal</th><th class="r">Valor S/Frete</th></tr>
    ${byCanal.map(c => `<tr><td>${c.name}</td><td class="r">${formatCurrency(c.value)}</td></tr>`).join("")}</table>
    <h3>Por UF</h3>
    <table><tr><th>UF</th><th class="r">Valor S/Frete</th><th class="r">ICMS UF Destino</th></tr>
    ${byUF.map(u => `<tr><td>${u.uf}</td><td class="r">${formatCurrency(u.valor)}</td><td class="r">${formatCurrency(u.icms)}</td></tr>`).join("")}</table>
    ${cancDevByDate.length > 0 ? `<h3>Cancelamentos e Devoluções</h3>
    <table><tr><th>Data</th><th class="r">Cancelada</th><th class="r">Dev. Integ.</th><th class="r">Total</th></tr>
    ${cancDevByDate.map(([d, v]) => `<tr><td>${new Date(d + "T12:00:00").toLocaleDateString("pt-BR")}</td><td class="r red">${formatCurrency(v.cancelada)}</td><td class="r red">${formatCurrency(v.devolvida)}</td><td class="r b">${formatCurrency(v.total)}</td></tr>`).join("")}</table>` : ""}
    ${sellerGoals.length > 0 ? `<h3>🎯 Metas & Comissões por Vendedor</h3>
    <table><tr><th>Vendedor</th><th class="r">Meta</th><th class="r">Realizado</th><th class="r">% Atingido</th><th class="r">Falta p/ Meta</th><th class="r">Comissão</th></tr>
    ${sellerGoals.map(g => {
      const vendasF = filtered.filter(d => d.status === "Faturada");
      const vSales = vendasF.filter(d => d.vendedora === g.vendedor);
      const real = vSales.reduce((s,d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const pct = g.meta_valor > 0 ? Math.round((real/g.meta_valor)*100) : 0;
      const falta = Math.max(0, g.meta_valor - real);
      const comms = commissionRates.filter(c => c.vendedor === g.vendedor);
      let totalC = 0;
      comms.forEach(c => { const cs = c.canal ? vSales.filter(d => d.categoria === c.canal) : vSales; totalC += cs.reduce((s,d) => s + (d.valor_sem_frete || d.valor_total || 0), 0) * (c.percentual/100); });
      return `<tr><td>${g.vendedor}</td><td class="r">${formatCurrency(g.meta_valor)}</td><td class="r b">${formatCurrency(real)}</td><td class="r ${pct>=100?'g':'red'} b">${pct}%</td><td class="r ${falta>0?'red':'g'}">${falta>0?formatCurrency(falta):'✓ Meta batida!'}</td><td class="r g b">${totalC>0?formatCurrency(totalC):'—'}</td></tr>`;
    }).join("")}</table>` : ""}
    ${aiHtml}
    <script>window.print();</script></body></html>`;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  };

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
        // pending: rows that need validation (highlight flag) and not yet validated
        const reqParc = ((o as any).requisicao_parceiro || "").toString().trim();
        const mInfo = reqParc ? magentoInfo.get(reqParc) : undefined;
        const isTeleVendas = ((o as any).categoria || "").toString().trim().toLowerCase() === "tele vendas";
        const hasCoupon = isTeleVendas && !!mInfo?.coupon_code;
        const hasNote = isTeleVendas && !!mInfo?.customer_note;
        const pulledFromMagento = isTeleVendas && !!reqParc && !!o.vendedora && o.vendedora.trim().toUpperCase() !== "HF";
        const highlight = pulledFromMagento || hasCoupon || hasNote;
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
      } catch (e) { console.warn("[visible-validations]", e); }
    })();
    return () => { cancel = true; };
  }, [accessReady, tablePagedValidationKey, user]);


  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-2 gap-2">
            <DashboardHeader title="Relatórios de Vendas" subtitle="Dashboard analítico completo — dados atualizados a cada 12 horas" />
            <ExportPageButton targetId="relatorios-content" filename="relatorio-vendas" />
          </div>

          <div id="relatorios-content" className="space-y-6">

            {/* Filters — only Sync + Manual Upload */}
            <GlowCard delay={0.05}>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5 tracking-wider">Data Início</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-full justify-start text-left font-mono text-sm h-10">
                        <CalendarIcon className="mr-2 h-4 w-4 text-primary" />{format(dateFrom, "dd/MM/yyyy")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar mode="single" selected={dateFrom} onSelect={(d) => d && setDateFrom(d)} initialFocus className="p-3 pointer-events-auto" />
                    </PopoverContent>
                  </Popover>
                </div>
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5 tracking-wider">Data Fim</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-full justify-start text-left font-mono text-sm h-10">
                        <CalendarIcon className="mr-2 h-4 w-4 text-primary" />{format(dateTo, "dd/MM/yyyy")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar mode="single" selected={dateTo} onSelect={(d) => d && setDateTo(d)} initialFocus className="p-3 pointer-events-auto" />
                    </PopoverContent>
                  </Popover>
                </div>
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5 tracking-wider">Vendedor</label>
                  <select value={filterVendedora} onChange={e => setFilterVendedora(e.target.value)}
                    className="w-full px-3 py-2 h-10 bg-secondary/50 border border-border rounded-lg text-sm font-mono text-foreground focus:ring-2 focus:ring-primary/50">
                    <option value="all">Todos</option>
                    {activeVendedoras.map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={handleSaveSheetUrl} disabled={sheetSyncing || !sheetUrl.trim()} className="gap-1.5 font-mono text-xs h-10">
                    {sheetSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    Sincronizar
                  </Button>
                </div>
                {canUpload && (
                <div className="flex gap-2">
                  <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" />
                  <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading} className="gap-1.5 font-mono text-xs h-10">
                    <Upload className="w-3.5 h-3.5" /> {uploading ? "..." : "Forma Manual"}
                  </Button>
                </div>
                )}
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={exportPdf} className="gap-1.5 font-mono text-xs h-10">
                    <Download className="w-3.5 h-3.5" /> PDF
                  </Button>
                </div>
              </div>
              {lastUpdated && (
                <p className="text-[10px] font-mono text-muted-foreground mt-3 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                  Última atualização: {lastUpdated.toLocaleTimeString("pt-BR")} • Auto-refresh: 12h
                </p>
              )}
            </GlowCard>

            {allData.length === 0 ? (
              <GlowCard delay={0.1} className="text-center py-16">
                <FileText className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-50" />
                <p className="text-sm font-mono text-muted-foreground">Nenhum dado encontrado. Carregue uma planilha de vendas.</p>
              </GlowCard>
            ) : (
              <>
                {/* KPIs — Foco Vendedor */}
                {(() => {
                  const totalMetaVendedor = sellerGoals.reduce((s, g) => s + (g.meta_valor || 0), 0);
                  const pctAtingido = totalMetaVendedor > 0 ? Math.round((totalFaturada / totalMetaVendedor) * 100) : 0;
                  const totalComissaoVendedor = (() => {
                    const vendasF = periodFiltered.filter(d => !["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status));
                    let total = 0;
                    sellerGoals.forEach(g => {
                      const normalizedCanal = (g.canal || "").trim().toLowerCase();
                      const vendedorSales = vendasF.filter(d => d.vendedora === g.vendedor);
                      const canalSales = normalizedCanal
                        ? vendedorSales.filter(d => (d.categoria || "").trim().toLowerCase() === normalizedCanal || (d.canal || "").trim().toLowerCase() === normalizedCanal)
                        : vendedorSales;
                      const faturado = canalSales.filter(d => d.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
                      const meta = g.meta_valor || 0;
                      const pct = meta > 0 ? Math.round((faturado / meta) * 100) : 0;
                      const comm = commissionRates.find(c => c.vendedor === g.vendedor && (c.canal || "").trim().toLowerCase() === normalizedCanal)
                        || commissionRates.find(c => c.vendedor === g.vendedor && !(c.canal || "").trim());
                      const tiers = [
                        { threshold: 60, rate: comm?.pct_start || 0 },
                        { threshold: 80, rate: comm?.pct_media || 0 },
                        { threshold: 100, rate: comm?.pct_top || 0 },
                        { threshold: 101, rate: (comm?.pct_top || 0) + (comm?.pct_bonus || 0) },
                      ].filter(t => t.rate > 0);
                      let commPct = 0;
                      for (let i = tiers.length - 1; i >= 0; i--) {
                        if (pct >= tiers[i].threshold) { commPct = tiers[i].rate; break; }
                      }
                      total += faturado * (commPct / 100);
                    });
                    return total;
                  })();
                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <GlowCard delay={0.04} color="accent">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Faturado</span>
                          <div className="p-2.5 rounded-xl bg-accent/10 text-accent"><DollarSign className="w-5 h-5" /></div>
                        </div>
                        <div className="text-2xl font-mono font-bold text-accent">{formatCurrencyShort(totalFaturada)}</div>
                        <p className="text-[10px] font-mono text-muted-foreground mt-1">{numClientes} pedidos</p>
                      </GlowCard>
                      <GlowCard delay={0.08} color="primary">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Meta Total</span>
                          <div className="p-2.5 rounded-xl bg-primary/10 text-primary"><Target className="w-5 h-5" /></div>
                        </div>
                        <div className="text-2xl font-mono font-bold text-primary">{formatCurrencyShort(totalMetaVendedor)}</div>
                      </GlowCard>
                      <GlowCard delay={0.12} color={pctAtingido >= 100 ? "accent" : pctAtingido >= 60 ? "primary" : "destructive"}>
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">% Atingido</span>
                          <div className={`p-2.5 rounded-xl ${pctAtingido >= 100 ? "bg-accent/10 text-accent" : pctAtingido >= 60 ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive"}`}><TrendingUp className="w-5 h-5" /></div>
                        </div>
                        <div className={`text-2xl font-mono font-bold ${pctAtingido >= 100 ? "text-accent" : pctAtingido >= 60 ? "text-primary" : "text-destructive"}`}>{pctAtingido}%</div>
                      </GlowCard>
                      <GlowCard delay={0.16} color="accent">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Comissão</span>
                          <div className="p-2.5 rounded-xl bg-accent/10 text-accent"><DollarSign className="w-5 h-5" /></div>
                        </div>
                        <div className="text-2xl font-mono font-bold text-accent">{formatCurrencyShort(totalComissaoVendedor)}</div>
                      </GlowCard>
                    </div>
                  );
                })()}

                {/* Charts: Canal + Representante */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <GlowCard delay={0.27}>
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                      <ShoppingCart className="w-3.5 h-3.5 text-primary" />Venda por Canal
                    </h3>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={byCanal} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis type="number" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                        <YAxis dataKey="name" type="category" width={110} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                        <Bar dataKey="value" fill="hsl(var(--primary))" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </GlowCard>

                  <GlowCard delay={0.3}>
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                      <Users className="w-3.5 h-3.5 text-accent" />Valor S/Frete por Representante
                      <span className="text-[9px] text-primary ml-auto font-normal">clique para detalhar</span>
                    </h3>
                    <div className="space-y-1.5">
                      {byVendedora.map((v, i) => {
                        const maxVal = byVendedora[0]?.value || 1;
                        const pct = Math.round((v.value / maxVal) * 100);
                        const isSelected = vendedorDetail === v.name;
                        return (
                          <div key={v.name}
                            onClick={() => setVendedorDetail(isSelected ? null : v.name)}
                            className={`flex items-center gap-3 py-2 px-3 rounded-lg cursor-pointer transition-all ${isSelected ? "bg-primary/10 border border-primary/30" : "hover:bg-secondary/50"}`}>
                            <span className="text-xs font-mono text-primary w-[120px] truncate underline decoration-dotted">{v.name}</span>
                            <div className="flex-1 h-2.5 rounded-full bg-secondary overflow-hidden">
                              <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%`, opacity: 1 - i * 0.08 }} />
                            </div>
                            <span className="text-xs font-mono font-bold text-foreground min-w-[100px] text-right">{formatCurrency(v.value)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </GlowCard>
                </div>

                {/* Vendedor Detail Panel */}
                {vendedorDetail && vendedorDetailData && (
                  <GlowCard delay={0.05} color="accent">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-accent" />
                        Detalhes — <span className="text-accent font-bold text-sm">{vendedorDetail}</span>
                      </h3>
                      <button onClick={() => setVendedorDetail(null)}
                        className="text-xs font-mono text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg bg-secondary border border-border transition-colors">
                        ✕ Fechar
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-4 mb-5">
                      <div className="px-4 py-3 rounded-xl bg-secondary/50 border border-border">
                        <span className="text-[9px] font-mono uppercase text-muted-foreground block">Total Vendas</span>
                        <span className="text-lg font-mono font-bold text-primary">{formatCurrency(vendedorDetailData.total)}</span>
                      </div>
                      <div className="px-4 py-3 rounded-xl bg-secondary/50 border border-border">
                        <span className="text-[9px] font-mono uppercase text-muted-foreground block">Itens Vendidos</span>
                        <span className="text-lg font-mono font-bold text-foreground">{vendedorDetailData.count}</span>
                      </div>
                      <div className="px-4 py-3 rounded-xl bg-secondary/50 border border-border">
                        <span className="text-[9px] font-mono uppercase text-muted-foreground block">Setores</span>
                        <span className="text-lg font-mono font-bold text-foreground">{vendedorDetailData.sectors.length}</span>
                      </div>
                      <div className="px-4 py-3 rounded-xl bg-secondary/50 border border-border">
                        <span className="text-[9px] font-mono uppercase text-muted-foreground block">Plataformas</span>
                        <span className="text-lg font-mono font-bold text-foreground">{vendedorDetailData.platforms.length}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      {/* By Sector */}
                      <div>
                        <h4 className="text-[10px] font-mono uppercase text-muted-foreground mb-3">Por Setor/Categoria</h4>
                        <ResponsiveContainer width="100%" height={Math.max(vendedorDetailData.sectors.length * 34, 120)}>
                          <BarChart data={vendedorDetailData.sectors} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                            <XAxis type="number" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} tickFormatter={(v: number) => formatCurrency(v)} />
                            <YAxis dataKey="name" type="category" width={110} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                            <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                            <Bar dataKey="value" fill="hsl(var(--accent))" radius={[0, 6, 6, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      {/* By Platform */}
                      <div>
                        <h4 className="text-[10px] font-mono uppercase text-muted-foreground mb-3">Por Plataforma/Canal</h4>
                        {vendedorDetailData.platforms.map((p, i) => {
                          const maxP = vendedorDetailData.platforms[0]?.value || 1;
                          return (
                            <div key={p.name} className="mb-2">
                              <div className="flex justify-between text-[10px] mb-0.5">
                                <span className="font-mono text-foreground">{p.name}</span>
                                <span className="font-mono text-primary font-bold">{formatCurrency(p.value)}</span>
                              </div>
                              <div className="h-2 rounded-full bg-secondary overflow-hidden">
                                <div className="h-full rounded-full transition-all" style={{ width: `${(p.value / maxP) * 100}%`, backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {/* Daily */}
                      <div>
                        <h4 className="text-[10px] font-mono uppercase text-muted-foreground mb-3">Vendas Diárias</h4>
                        <ResponsiveContainer width="100%" height={180}>
                          <BarChart data={vendedorDetailData.daily}>
                            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                            <XAxis dataKey="day" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} tickFormatter={(v: number) => formatCurrency(v)} />
                            <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                            <Bar dataKey="value" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </GlowCard>
                )}


                <GlowCard delay={0.33}>
                  <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-5">Valor S/Frete por Dia</h3>
                  <ResponsiveContainer width="100%" height={340}>
                    <AreaChart data={byDia}>
                      <defs>
                        <linearGradient id="dayGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="day" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} tickFormatter={formatCurrencyShort} width={90} />
                      <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                      <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fill="url(#dayGrad)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </GlowCard>




                {/* METAS & COMISSÕES - Relatório Completo */}
                {sellerGoals.length > 0 && (
                  <GlowCard delay={0.41} color="accent">
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-5 flex items-center gap-2">
                      <Target className="w-4 h-4 text-accent" /> Relatório de Metas & Comissões por Vendedor
                    </h3>
                    
                    {/* Grouped Cards by Vendedor */}
                    {(() => {
                      const vendasF = filtered.filter(d => !["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status));

                      // Group goals by vendedor name
                      const groupedSellers = sellerGoals.reduce((acc, goal) => {
                        const name = goal.vendedor || "N/A";
                        if (!acc[name]) acc[name] = [];
                        acc[name].push(goal);
                        return acc;
                      }, {} as Record<string, typeof sellerGoals>);

                      let grandMeta = 0, grandReal = 0, grandComissao = 0;

                      const vendedorCards = Object.entries(groupedSellers).map(([vendedor, goals]) => {
                        const vendedorSales = vendasF.filter(d => d.vendedora === vendedor);
                        const totalRealizado = vendedorSales.filter(d => d.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);

                        const channels = goals.filter(g => (g.meta_valor || 0) > 0).map(goal => {
                          const canalKey = (goal.canal || "").trim();
                          const normalizedCanal = canalKey.toLowerCase();
                          const canalSales = normalizedCanal
                            ? vendedorSales.filter(d => (d.categoria || "").trim().toLowerCase() === normalizedCanal || (d.canal || "").trim().toLowerCase() === normalizedCanal)
                            : vendedorSales;

                          const faturado = canalSales.filter(d => d.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
                          const realizado = faturado; // Líquido p/ comissão é o faturado conforme solicitado
                          const meta = goal.meta_valor || 0;
                          const pct = meta > 0 ? Math.round((realizado / meta) * 100) : 0;
                          const falta = Math.max(0, meta - realizado);

                          const comm = commissionRates.find(c => c.vendedor === vendedor && (c.canal || "").trim().toLowerCase() === normalizedCanal)
                            || commissionRates.find(c => c.vendedor === vendedor && !(c.canal || "").trim());

                          const tiers = [
                            { name: "Start", threshold: 60, commRate: comm?.pct_start || 0 },
                            { name: "Média", threshold: 80, commRate: comm?.pct_media || 0 },
                            { name: "Top", threshold: 100, commRate: comm?.pct_top || 0 },
                            { name: "Bônus", threshold: 101, commRate: (comm?.pct_top || 0) + (comm?.pct_bonus || 0) },
                          ].filter(t => t.commRate > 0);

                          let commPct = 0;
                          let tierName = "Abaixo do Start";
                          for (let i = tiers.length - 1; i >= 0; i--) {
                            if (pct >= tiers[i].threshold) { commPct = tiers[i].commRate; tierName = tiers[i].name; break; }
                          }
                          const comissaoValor = realizado * (commPct / 100);

                          grandMeta += meta;
                          grandReal += realizado;
                          grandComissao += comissaoValor;

                          return { canal: canalKey || "Geral", meta, realizado, pct, falta, tierName, commPct, comissaoValor };
                        });

                        const totalMeta = channels.reduce((s, c) => s + c.meta, 0);

                        return (
                          <div key={vendedor} className="rounded-xl border border-border bg-card p-5 space-y-4">
                            {/* Vendedor header */}
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-mono font-bold text-foreground">{vendedor}</p>
                              <p className="text-xs font-mono text-muted-foreground">{channels.length} {channels.length === 1 ? "canal" : "canais"}</p>
                            </div>

                            {/* Per-channel rows */}
                            {channels.map(ch => {
                              const barColor = ch.pct >= 101 ? "bg-accent" : ch.pct >= 100 ? "bg-accent" : ch.pct >= 80 ? "bg-primary" : ch.pct >= 60 ? "bg-foreground" : "bg-destructive";
                              const pctColor = ch.pct >= 100 ? "text-accent" : ch.pct >= 80 ? "text-primary" : ch.pct >= 60 ? "text-foreground" : "text-destructive";
                              return (
                                <div key={ch.canal} className="rounded-lg bg-secondary/40 border border-border/30 p-3 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-mono font-bold text-foreground">{ch.canal}</span>
                                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${
                                        ch.pct >= 100 ? "bg-accent/15 text-accent" : ch.pct >= 80 ? "bg-primary/15 text-primary" : ch.pct >= 60 ? "bg-secondary text-foreground" : "bg-destructive/15 text-destructive"
                                      }`}>{ch.tierName}</span>
                                    </div>
                                    <span className={`font-mono font-bold text-lg ${pctColor}`}>{ch.pct}%</span>
                                  </div>

                                  <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                                    <div className={`h-full rounded-full transition-all duration-500 ${barColor}`} style={{ width: `${Math.min(ch.pct, 100)}%` }} />
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                                    <div>
                                      <p className="text-[9px] font-mono uppercase text-muted-foreground">Meta</p>
                                      <p className="text-xs font-mono font-bold text-muted-foreground">{formatCurrency(ch.meta)}</p>
                                    </div>
                                    <div>
                                      <p className="text-[9px] font-mono uppercase text-muted-foreground">Realizado</p>
                                      <p className="text-xs font-mono font-bold text-foreground">{formatCurrency(ch.realizado)}</p>
                                    </div>
                                    <div>
                                      <p className="text-[9px] font-mono uppercase text-muted-foreground">{ch.falta > 0 ? "Falta" : "Excedente"}</p>
                                      <p className={`text-xs font-mono font-bold ${ch.falta > 0 ? "text-destructive" : "text-accent"}`}>
                                        {ch.falta > 0 ? formatCurrency(ch.falta) : `+${formatCurrency(ch.realizado - ch.meta)}`}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[9px] font-mono uppercase text-muted-foreground">Comissão</p>
                                      <p className="text-xs font-mono font-bold text-accent">{formatCurrency(ch.comissaoValor)}</p>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}

                            {channels.length > 1 && (
                              <div className="pt-2 border-t border-border/50 flex justify-between text-xs font-mono">
                                <span className="text-muted-foreground">Total Metas</span>
                                <span className="font-bold text-foreground">{formatCurrency(totalMeta)}</span>
                              </div>
                            )}
                          </div>
                        );
                      });

                      return (
                        <>
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-4">
                            {vendedorCards}
                          </div>
                          <div className="flex flex-wrap gap-6 justify-end pt-4 border-t border-border">
                            <div className="text-right">
                              <p className="text-[9px] font-mono uppercase text-muted-foreground">Total Metas</p>
                              <p className="text-sm font-mono font-bold text-foreground">{formatCurrency(grandMeta)}</p>
                            </div>
                            <div className="text-right">
                              <p className="text-[9px] font-mono uppercase text-muted-foreground">Total Realizado</p>
                              <p className="text-sm font-mono font-bold text-foreground">{formatCurrency(grandReal)}</p>
                            </div>
                            <div className="text-right">
                              <p className="text-[9px] font-mono uppercase text-muted-foreground">Total Comissões</p>
                              <p className="text-sm font-mono font-bold text-accent">{formatCurrency(grandComissao)}</p>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </GlowCard>
                )}




                {/* Coach IA de Vendas */}
                <GlowCard delay={0.42} color="accent">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                      <Brain className="w-4 h-4 text-accent" />🧠 Coach IA de Vendas
                    </h3>
                  </div>
                  <p className="text-[10px] text-muted-foreground font-mono mb-4">
                    Informe o setor/nicho em que você atua para receber um guia completo com scripts de abordagem por <strong>📞 Telefone</strong>, <strong>💬 WhatsApp</strong>, <strong>📧 E-mail</strong> e <strong>🏪 Loja Presencial</strong>, além de gatilhos mentais e contorno de objeções.
                  </p>
                  <div className="flex flex-wrap items-end gap-3 mb-4">
                    <div className="flex-1 min-w-[220px]">
                      <label className="text-[9px] font-mono text-muted-foreground uppercase block mb-1">Qual é o seu nicho/setor de vendas?</label>
                      <input
                        type="text"
                        value={aiNicho}
                        onChange={e => setAiNicho(e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter" && aiNicho.trim()) handleCoachAi(); }}
                        placeholder="Ex: Móveis para escritório, Pet shop, Restaurante, Materiais elétricos..."
                        className="w-full px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>
                    <Button onClick={handleCoachAi} disabled={coachAiLoading || !aiNicho.trim()} size="sm" className="gap-2 font-mono text-xs bg-gradient-to-r from-primary to-accent hover:opacity-90 h-10">
                      {coachAiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Brain className="w-4 h-4" />}
                      {coachAiLoading ? "Gerando guia..." : "Gerar Guia de Vendas"}
                    </Button>
                  </div>
                  {coachAiResult ? (
                    <div className="coach-ai-result prose prose-sm prose-invert max-w-none font-mono text-sm text-foreground leading-relaxed [&>hr]:my-8 [&>hr]:border-accent/30 [&>h2]:mt-8 [&>h2]:mb-4 [&>h2]:text-base [&>h2]:text-accent [&>h3]:mt-5 [&>h3]:mb-2 [&>h3]:text-primary [&>p]:mb-3 [&>ul]:mb-4 [&>ul>li]:mb-1.5">
                      <ReactMarkdown>{coachAiResult}</ReactMarkdown>
                    </div>
                  ) : (
                    <div className="text-center py-10 opacity-60">
                      <Brain className="w-10 h-10 text-muted-foreground mx-auto mb-3 opacity-40" />
                      <p className="text-xs text-muted-foreground font-mono">
                        Digite seu nicho acima e clique em "Gerar Guia de Vendas"
                      </p>
                      <p className="text-[9px] text-muted-foreground font-mono mt-1">
                        Você receberá scripts prontos para Telefone, WhatsApp, E-mail e Loja
                      </p>
                    </div>
                  )}
                </GlowCard>

                {/* AI Analysis - Relatório Comparativo */}
                <GlowCard delay={0.44} color="accent">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-accent" />Análise Inteligente (IA)
                    </h3>
                      <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="text-[9px] font-mono text-muted-foreground uppercase block mb-0.5">Comparar com</label>
                        <div className="flex flex-wrap items-center gap-2">
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="outline" className={cn("w-[150px] justify-start text-left font-mono text-xs h-9")}>
                                <CalendarIcon className="mr-2 h-3.5 w-3.5" />{format(compareFrom, "dd/MM/yyyy")}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                              <Calendar
                                mode="single"
                                selected={compareFrom}
                                onSelect={(d) => { if (!d) return; setCompareFrom(d); setCompareYear(d.getFullYear()); }}
                                initialFocus
                                className="p-3 pointer-events-auto"
                              />
                            </PopoverContent>
                          </Popover>
                          <span className="text-[9px] font-mono text-muted-foreground">até</span>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="outline" className={cn("w-[150px] justify-start text-left font-mono text-xs h-9")}>
                                <CalendarIcon className="mr-2 h-3.5 w-3.5" />{format(compareTo, "dd/MM/yyyy")}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                              <Calendar
                                mode="single"
                                selected={compareTo}
                                onSelect={(d) => { if (!d) return; setCompareTo(d); setCompareYear(d.getFullYear()); }}
                                initialFocus
                                className="p-3 pointer-events-auto"
                              />
                            </PopoverContent>
                          </Popover>
                          <select
                            value={compareYear}
                            onChange={e => handleCompareYearChange(Number(e.target.value))}
                            className="px-2 py-1.5 bg-secondary border border-border rounded-md text-xs font-mono text-foreground"
                          >
                            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                          </select>
                        </div>
                      </div>
                      <Button onClick={handleAiAnalysis} disabled={aiLoading} size="sm" className="gap-2 font-mono text-xs bg-gradient-to-r from-primary to-accent hover:opacity-90">
                        {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                        {aiLoading ? "Analisando..." : "Gerar Análise"}
                      </Button>
                    </div>
                  </div>
                  {aiAnalysis ? (
                    <div className="prose prose-sm prose-invert max-w-none font-mono text-sm text-foreground leading-relaxed">
                      <ReactMarkdown>{aiAnalysis}</ReactMarkdown>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground font-mono text-center py-8 opacity-60">
                      Selecione o período de comparação e clique para gerar uma análise inteligente do período, com comparação e recomendações.
                    </p>
                  )}
                </GlowCard>

                {/* Display Products / Detail Table */}
                <GlowCard delay={0.44} className="scroll-mt-4" ><a id="detalhamento-vendas" />
                  <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                    <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-primary" />Detalhamento de Vendas (NF) ({tableFiltered.length}{tableFiltered.length !== filtered.length ? `/${filtered.length}` : ""} registros)
                    </h3>
                    <div className="flex items-center gap-3 flex-wrap">
                      <div className="inline-flex rounded-md border border-border overflow-hidden">
                        {([
                          { k: "pending", label: "Para Validar" },
                          { k: "validated", label: "Validados" },
                          { k: "all", label: "Todos" },
                        ] as const).map((t) => (
                          <button
                            key={t.k}
                            onClick={() => { setValidationTab(t.k); setTablePage(0); }}
                            className={cn(
                              "px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider transition-colors",
                              validationTab === t.k ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground hover:bg-secondary/50"
                            )}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={tableSearch}
                          onChange={(e) => { setTableSearch(e.target.value); setTablePage(0); }}
                          placeholder="Buscar por NF, cliente, Magento ou vendedora..."
                          className="h-8 pl-8 text-xs w-72"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                       <thead><tr className="border-b border-border">
                        {["NF", "Cliente", "Pedidos", "Qtd", "Total NF", "Data", "Vendedora", "Empresa", "Status", "Validação"].map(h => (
                          <th key={h} className="text-left py-2.5 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">{h}</th>
                        ))}
                      </tr></thead>
                      <tbody>
                        {tablePaged.map(o => {
                          const stats = clientStats.get((o.cliente || "").trim());
                          const totalPedidos = stats?.faturadas ?? 0;
                          const recorrente = totalPedidos > 1;
                          const reqParc = ((o as any).requisicao_parceiro || "").toString().trim();
                          const mInfo = reqParc ? magentoInfo.get(reqParc) : undefined;
                          const isTeleVendas = ((o as any).categoria || "").toString().trim().toLowerCase() === "tele vendas";
                          const hasCoupon = isTeleVendas && !!mInfo?.coupon_code;
                          const hasNote = isTeleVendas && !!mInfo?.customer_note;
                          const pulledFromMagento = isTeleVendas && !!reqParc && !!o.vendedora && o.vendedora.trim().toUpperCase() !== "HF";
                          const highlight = pulledFromMagento || hasCoupon || hasNote;
                          const flags: string[] = [];
                          if (pulledFromMagento) flags.push(`Tele Vendas do Magento puxado por ${o.vendedora}`);
                          if (hasCoupon) flags.push(`Cupom: ${mInfo?.coupon_code}`);
                          if (hasNote) flags.push(`Comentário: ${mInfo?.customer_note}`);
                          const validation = o.numero_pedido ? validations.get((o.numero_pedido ?? "").toString().trim()) : undefined;
                          const isValidated = !!validation;
                          const rowClass = isValidated
                            ? "bg-emerald-500/15 hover:bg-emerald-500/25"
                            : hasNote
                              ? "bg-lime-400/15 hover:bg-lime-400/25"
                              : highlight
                                ? "bg-yellow-500/10 hover:bg-yellow-500/20"
                                : "hover:bg-secondary/30";
                          const rowTitle = isValidated
                            ? `✅ Validado por ${validation!.by_name || validation!.by_email || "?"} em ${new Date(validation!.at).toLocaleString("pt-BR")}`
                            : (flags.length ? `⚠️ ${flags.join(" · ")}` : undefined);
                          return (
                          <tr key={o.id} className={cn("border-b border-border/50 transition-colors", rowClass)} title={rowTitle}>
                            <td className="py-2.5 px-2 text-xs font-mono text-primary font-bold cursor-pointer hover:underline" onClick={() => setSaleDetail(o)} title="Ver detalhes completos do pedido">{o.numero_pedido || "—"}</td>
                            <td className="py-2.5 px-2 text-xs text-foreground truncate max-w-[260px] cursor-pointer hover:text-primary hover:underline" title={`${(o as any).nome_cliente || "Cliente"} (cód. ${o.cliente}) — ${totalPedidos} pedido(s) faturado(s) no histórico. Clique para ver detalhes.`} onClick={() => setSaleDetail(o)}>
                              <div className="flex flex-col leading-tight">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-medium truncate">{(o as any).nome_cliente || o.cliente || "—"}</span>
                                  {recorrente && <span className="px-1.5 py-0.5 rounded-full text-[9px] font-mono bg-accent/15 text-accent" title="Cliente recorrente">★</span>}
                                </div>
                                {(o as any).nome_cliente && <span className="text-[9px] font-mono text-muted-foreground">cód. {o.cliente || "—"}</span>}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-xs font-mono text-center">
                              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-medium", recorrente ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")} title={`${totalPedidos} NF(s) faturada(s) — total histórico: ${formatCurrency(stats?.totalValor || 0)}`}>
                                {totalPedidos}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-xs font-mono text-foreground text-center">{o.quantidade}</td>
                            <td className="py-2.5 px-2 text-xs font-mono text-foreground text-right font-bold">{formatCurrency(o.valor_total)}</td>
                            <td className="py-2.5 px-2 text-xs font-mono text-muted-foreground">{new Date(o.data_pedido).toLocaleDateString("pt-BR")}</td>
                            <td className="py-2.5 px-2 text-xs text-primary truncate max-w-[140px] cursor-pointer underline decoration-dotted" onClick={() => setVendedorDetail(vendedorDetail === o.vendedora ? null : o.vendedora)}>{o.vendedora}</td>
                            <td className="py-2.5 px-2 text-xs text-muted-foreground truncate max-w-[100px]">{o.empresa || "—"}</td>
                            <td className="py-2.5 px-2">
                              <span className={cn("px-2.5 py-1 rounded-full text-[10px] font-mono font-medium", {
                                "bg-accent/15 text-accent": o.status === "Faturada",
                                "bg-destructive/15 text-destructive": o.status === "Cancelada",
                                "bg-yellow-500/15 text-yellow-400": !["Faturada", "Cancelada"].includes(o.status),
                              })}>{o.status}</span>
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              {isValidated ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-emerald-500/20 text-emerald-500" title={rowTitle}>
                                  <CheckCircle className="w-3 h-3" />
                                  {(validation!.by_name || validation!.by_email || "").split(" ")[0] || "OK"}
                                </span>
                              ) : highlight && o.numero_pedido ? (
                                <Button size="sm" variant="outline" className="h-6 px-2 text-[10px] font-mono" onClick={() => handleValidate(o.numero_pedido!)} title="Marcar este pedido como validado">
                                  Validar
                                </Button>
                              ) : (
                                <span className="text-[10px] text-muted-foreground">—</span>
                              )}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {tableTotalPages > 1 && (
                    <div className="flex items-center justify-between mt-4 pt-4 border-t border-border">
                      <span className="text-[10px] font-mono text-muted-foreground">Página {tablePage + 1} de {tableTotalPages}</span>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => { setTablePage(Math.max(0, tablePage - 1)); document.getElementById('detalhamento-vendas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} disabled={tablePage === 0} className="font-mono text-xs">← Anterior</Button>
                        <Button variant="outline" size="sm" onClick={() => { setTablePage(Math.min(tableTotalPages - 1, tablePage + 1)); document.getElementById('detalhamento-vendas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} disabled={tablePage >= tableTotalPages - 1} className="font-mono text-xs">Próxima →</Button>
                      </div>
                    </div>
                  )}
                </GlowCard>
              </>
            )}
          </div>
        </AnimatedPage>
      </main>
      <SaleDetailDialog sale={saleDetail as any} onClose={() => setSaleDetail(null)} />
    </div>
  );
};

export default RelatoriosPage;
