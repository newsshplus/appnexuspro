import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useCachedData } from "@/hooks/useCachedData";
import { format, startOfMonth, endOfMonth, getDaysInMonth, getDate, startOfWeek, addDays } from "date-fns";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import BusinessHealthCard from "@/components/BusinessHealthCard";
import { supabase } from "@/integrations/supabase/client";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { useAuth } from "@/hooks/useAuth";
import { useAiTokens } from "@/hooks/useAiTokens";
import { useActivityLog } from "@/hooks/useActivityLog";
import { useSync } from "@/contexts/SyncContext";
import {
  DollarSign, Users, TrendingUp as TrendingUpIcon, BarChart3, CalendarIcon,
  ShoppingCart, RefreshCw, Sparkles, Loader2, Target, Brain,
  ChevronDown, ChevronUp, AlertTriangle, Building2, Truck, Activity, Package, Tag, Eye, Download, Info, ArrowRight, Zap,
  Search, Pencil, Trash2, Plus, Edit2, Upload, History
} from "lucide-react";
import {
  Bar, BarChart, PieChart, Pie, Cell,
  ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Area, AreaChart, Line, LineChart
} from "recharts";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "@/hooks/use-toast";
import ReactMarkdown from "react-markdown";
import { SalesGeographyPanel } from "@/components/SalesGeographyPanel";
import { ExportPageButton } from "@/components/ExportPageButton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { 
  sheetUrlToCsv, 
  fetchSheetData, 
  detectAmbiguousDateFormat, 
  parseSheetDate,
  dedupeSalesOrderUpserts,
  normalizeSheetIdentifier,
} from "@/lib/google-sheets";
import { openExternalProductUrl } from "@/lib/external-links";
import {
  getCacheString,
  getJsonCache,
  getJsonCacheSync,
  listCacheKeysSync,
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
  valor_total: number;
  valor_sem_frete: number;
  valor_frete: number;
  status: string;
  empresa: string;
  canal: string;
  estado: string;
  cidade: string;
  forma_pagto: string;
  categoria: string;
  matriz_filial: string;
  tipo_cliente: string;
  icms_uf_destino: number;
}

const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const YEARS = [2024, 2025, 2026];
const PIE_COLORS = [
  "hsl(var(--primary))", "hsl(var(--accent))", "hsl(var(--destructive))",
  "hsl(45 80% 55%)", "hsl(280 60% 55%)", "hsl(200 70% 50%)",
  "hsl(150 60% 45%)", "hsl(330 60% 55%)"
];

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 12,
  boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
  fontFamily: "Inter, sans-serif",
  fontSize: 12,
  padding: '10px 14px',
};

const formatCurrency = (val: any) => {
  if (val === null || val === undefined || typeof val !== "number" || isNaN(val)) return "R$ 0,00";
  return `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatCurrencyShort = (val: number | null | undefined) => {
  if (val === null || val === undefined || isNaN(val)) return "R$ 0";
  if (val >= 1000000) return `R$ ${(val / 1000000).toFixed(1)}M`;
  if (val >= 1000) return `R$ ${(val / 1000).toFixed(1)}k`;
  return formatCurrency(val);
};

const shiftDateToYear = (baseDate: Date, targetYear: number) => {
  const maxDay = getDaysInMonth(new Date(targetYear, baseDate.getMonth(), 1));
  return new Date(targetYear, baseDate.getMonth(), Math.min(baseDate.getDate(), maxDay));
};

type FilterMode = "month" | "custom";

const CACHE_KEY = "warroom_sales_cache_v2";
const CACHE_TS_KEY = "warroom_sales_cache_v2_ts";
const CACHE_MAX_AGE = 12 * 60 * 60 * 1000;
const SALES_SELECT_FIELDS = "id,numero_pedido,data_pedido,vendedora,cliente,valor_total,valor_sem_frete,valor_frete,status,empresa,canal,estado,cidade,forma_pagto,categoria,matriz_filial,tipo_cliente,icms_uf_destino";
const SHEETS_URL_KEY = "relatorios_sheets_url";
const SHEETS_GID_KEY = "relatorios_sheets_gid";


const WarRoomPage = () => {
  const { filterSales, canSeeAll, allowedSellers, filterReady } = useSalesFilter();
  const { startSync, updateProgress, endSync } = useSync();
  const { sellerAssignment } = useAuth();
  const { logAction } = useActivityLog();
  const { consumeToken, hasTokens, tokensRemaining, refreshTokens } = useAiTokens();
  const [selectedSeller, setSelectedSeller] = useState<string>("__all__");
  const [expandedDevSeller, setExpandedDevSeller] = useState<string | null>(null);
  const [showTodayBreakdown, setShowTodayBreakdown] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedDayFilter, setSelectedDayFilter] = useState<string | null>(null);
  const [todayViewDate, setTodayViewDate] = useState<string>(() => format(new Date(), "yyyy-MM-dd"));
  
  // Magento Inventory & Competitors State
  const [inventorySearch, setInventorySearch] = useState("");
  const [inventoryFilter, setInventoryFilter] = useState("all");
  const [inventoryLimit, setInventoryLimit] = useState(50);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingCompetitor, setEditingCompetitor] = useState<any>(null);
  const [topSellersSkus, setTopSellersSkus] = useState<Set<string>>(new Set());

  // Auto-set seller filter for non-admin users
  useEffect(() => {
    if (!canSeeAll && sellerAssignment?.seller_name) {
      setSelectedSeller(sellerAssignment.seller_name);
    }
  }, [canSeeAll, sellerAssignment]);
  const [allData, setAllData] = useState<SalesOrder[]>(() => {
    try {
        for (const key of listCacheKeysSync("warroom_sales_cache_v4_")) {
        const cached = getJsonCacheSync<SalesOrder[]>(key);
        if (cached?.length) return cached;
      }
    } catch {}
    return [];
  });
  const [loading, setLoading] = useState(false);
  const [sheetSyncing, setSheetSyncing] = useState(false);
  const [magentoSyncing, setMagentoSyncing] = useState(false);
  const [sheetUrl, setSheetUrl] = useState(() => localStorage.getItem(SHEETS_URL_KEY) || "");
  const [sheetGid, setSheetGid] = useState(() => localStorage.getItem(SHEETS_GID_KEY) || "0");

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const { data, error } = await (supabase as any).from("system_settings").select("key, value").in("key", ["sheets_url", "sheets_gid"]);
        if (error) throw error;
        if (data) {
          data.forEach((s: any) => {
            if (s.key === "sheets_url" && s.value) { setSheetUrl(s.value); localStorage.setItem(SHEETS_URL_KEY, s.value); }
            if (s.key === "sheets_gid" && s.value) { setSheetGid(s.value); localStorage.setItem(SHEETS_GID_KEY, s.value); }
          });
        }
      } catch (err) {
        console.error("Error loading system settings:", err);
      }
    };
    loadSettings();
  }, []);

  const currentCacheKeyRef = useRef<string | null>(null);
  const allowedScopeKey = useMemo(() => {
    if (canSeeAll) return "all";
    return (allowedSellers || []).map((seller) => seller.trim().toLowerCase()).sort().join("|") || "none";
  }, [canSeeAll, allowedSellers]);


  const fetchSalesData = useCallback(async () => {
    const allRows: SalesOrder[] = [];
    let from = 0;
    const batchSize = 1000;
    let batchCount = 0;
    while (true) {
      const { data, error } = await supabase.from("sales_orders").select(SALES_SELECT_FIELDS).range(from, from + batchSize - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      allRows.push(...(data as SalesOrder[]));
      from += batchSize;
      batchCount++;
      if (typeof updateProgress === "function") updateProgress(Math.min(90, batchCount * 20));
      if (data.length < batchSize) break;
    }
    return filterSales(allRows);
  }, [filterSales]);

  const { data: cachedSales, refreshing: syncing, refresh: forceRefresh } = useCachedData<SalesOrder[]>(
    `warroom_sales_v5_${allowedScopeKey}`,
    fetchSalesData,
    {
      enabled: filterReady,
      onSuccess: (data) => {
        setAllData(data);
      }
    }
  );

  useEffect(() => {
    if (cachedSales) {
      setAllData(cachedSales);
    }
  }, [cachedSales]);

  const loadData = useCallback(async (force = false) => {
    if (force) forceRefresh();
  }, [forceRefresh]);
  const backgroundRefreshWarRoom = useCallback(async () => {
    startSync("Sincronizando vendas");
    try {
      const allRows: SalesOrder[] = [];
      let from = 0;
      const batchSize = 1000;
      let batchCount = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select(SALES_SELECT_FIELDS).range(from, from + batchSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...(data as SalesOrder[]));
        from += batchSize;
        batchCount++;
        updateProgress(Math.min(90, batchCount * 20));
        if (data.length < batchSize) break;
      }
      const filtered = filterSales(allRows);
      setAllData(filtered);
    } finally {
      endSync();
    }
  }, [filterSales, startSync, updateProgress, endSync]);

  const backgroundRefresh = useCallback(async (cacheKey: string, cacheTsKey: string) => {
    // Check if cache is fresh enough (< 5 min) to skip background refresh
    try {
      const ts = await getCacheString(cacheTsKey);
      if (ts && Date.now() - Number(ts) < 5 * 60 * 1000) return;
    } catch {}

    startSync("Atualizando dados");
    try {
      const allRows: SalesOrder[] = [];
      let from = 0;
      const batchSize = 1000;
      let batchCount = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select(SALES_SELECT_FIELDS).range(from, from + batchSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...(data as SalesOrder[]));
        from += batchSize;
        batchCount++;
        updateProgress(Math.min(90, batchCount * 20));
        if (data.length < batchSize) break;
      }
      const filtered = filterSales(allRows);
      setAllData(filtered);
      try {
        setJsonCache(cacheKey, filtered);
        setCacheString(cacheTsKey, String(Date.now()));
      } catch {}
    } catch (err) {
      console.error("[bg-sync]", err);
    } finally {
      endSync();
    }
  }, [filterSales, startSync, updateProgress, endSync]);

  const syncFromSheet = useCallback(async (silent = false): Promise<boolean> => {
    const savedUrl = sheetUrl || localStorage.getItem(SHEETS_URL_KEY) || "";
    const savedGid = sheetGid || localStorage.getItem(SHEETS_GID_KEY) || "0";

    if (!savedUrl) return false;

    const csvUrl = sheetUrlToCsv(savedUrl, savedGid);
    if (!csvUrl) {
      if (!silent) toast({ title: "URL inválida", variant: "destructive" });
      return false;
    }

    setSheetSyncing(true);
    startSync("Sincronizando vendas da planilha");

    try {
      const rows = await fetchSheetData(csvUrl);
      if (rows.length === 0) {
        if (!silent) toast({ title: "Planilha vazia", variant: "destructive" });
        return false;
      }

      const detectedDateFormat = detectAmbiguousDateFormat(rows);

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
          vendedora: r.representante || "",
          cliente: r.cliente || "",
          sku: r.sku || "",
          descricao: r.descricao || "",
          quantidade: Number(r.quantidade) > 0 ? Number(r.quantidade) : 1,
          valor_unitario: Number(r.valorUnitario || r.valorSemFrete || r.valorItens) || 0,
          valor_total: Number(r.valorSemFrete || r.valorItens) || 0,
          valor_sem_frete: Number(r.valorSemFrete || r.valorItens) || 0,
          status: r.status || "Faturada",
          empresa: r.empresa || "",
          canal: r.canal || "",
          cidade: r.cidade || "",
          estado: r.estado || "",
          tipo_cliente: r.tipoCliente || "",
          valor_frete: r.valorFrete || 0,
          icms_uf_destino: r.icmsUfDestino || 0,
          forma_pagto: r.formaPagto || "",
          categoria: r.categoria || "",
          matriz_filial: r.matrizFilial || "",
        };
      }).filter((r): r is NonNullable<typeof r> => !!r);

      const mapped = dedupeSalesOrderUpserts(rawMapped);

      const batchSize = 200;
      for (let i = 0; i < mapped.length; i += batchSize) {
        const { error } = await supabase.from("sales_orders").upsert(mapped.slice(i, i + batchSize), { onConflict: "numero_pedido" });
        if (error) throw new Error(error.message);
        updateProgress(Math.min(95, (i / mapped.length) * 100));
      }

      if (!silent) toast({ title: "Sincronização concluída", description: `${mapped.length} pedidos atualizados.` });
      await loadData(true);
      return true;
    } catch (err: any) {
      console.error(err);
      if (!silent) toast({ title: "Erro na sincronização", description: err.message, variant: "destructive" });
      return false;
    } finally {
      setSheetSyncing(false);
      endSync();
    }
  }, [sheetUrl, sheetGid, startSync, updateProgress, endSync, loadData]);

  const [filterMode, setFilterMode] = useState<FilterMode>("month");
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth());
  const [customFrom, setCustomFrom] = useState<Date>(startOfMonth(now));
  const [customTo, setCustomTo] = useState<Date>(now);

  const syncFromMagento = useCallback(async (customStartDate?: string, customEndDate?: string) => {
    setMagentoSyncing(true);
    const start = customStartDate || (filterMode === "month" ? startOfMonth(new Date(selectedYear, selectedMonth, 1)).toISOString().split('T')[0] : customFrom.toISOString().split('T')[0]);
    const end = customEndDate || (filterMode === "month" ? endOfMonth(new Date(selectedYear, selectedMonth, 1)).toISOString().split('T')[0] : customTo.toISOString().split('T')[0]);
    
    startSync(`Sincronizando pedidos Magento (${start} até ${end})`);
    try {
      const { data, error } = await supabase.functions.invoke("magento-sync-orders", {
        body: { startDate: start, endDate: end }
      });
      if (error) throw error;
      toast({ 
        title: "Sincronização Magento concluída", 
        description: `${data.count} pedidos atualizados para o período selecionado.` 
      });
      await loadData(true);
    } catch (err: any) {
      toast({ 
        title: "Erro na sincronização Magento", 
        description: err.message, 
        variant: "destructive" 
      });
    } finally {
      setMagentoSyncing(false);
      endSync();
    }
  }, [loadData, startSync, endSync, filterMode, selectedYear, selectedMonth, customFrom, customTo]);


  useEffect(() => {
    if (!filterReady) return;
    void loadData(false);
  }, [filterReady, loadData]);

  useEffect(() => {
    const hydrateLatestCache = () => {
      currentCacheKeyRef.current = null;
      void loadData(false);
    };
    const requestSalesSync = () => {
      void syncFromSheet(true);
    };

    window.addEventListener("nexus:sales-cache-updated", hydrateLatestCache);
    window.addEventListener("nexus:request-sales-sync", requestSalesSync);
    window.addEventListener("nexus:system-sync-completed", requestSalesSync);
    return () => {
      window.removeEventListener("nexus:sales-cache-updated", hydrateLatestCache);
      window.removeEventListener("nexus:request-sales-sync", requestSalesSync);
      window.removeEventListener("nexus:system-sync-completed", requestSalesSync);
    };
  }, [loadData, syncFromSheet]);

  const [aiAnalysis, setAiAnalysis] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [coachAnalysis, setCoachAnalysis] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachNicho, setCoachNicho] = useState("");
  const [ceoAnalysis, setCeoAnalysis] = useState("");
  const [ceoLoading, setCeoLoading] = useState(false);
  const [sellerGoals, setSellerGoals] = useState<Array<{ vendedor: string; meta_valor: number; meta_semanal: number; bonus_semanal: number; canal: string }>>([]);
  const [commissionRates, setCommissionRates] = useState<Array<{ vendedor: string; canal: string; percentual: number; pct_start: number; pct_media: number; pct_top: number; pct_bonus: number }>>([]);
  const [freightProfit, setFreightProfit] = useState<{ receita: number; custo: number }>({ receita: 0, custo: 0 });

  // Independent month/year for the "Ranking de Metas" section (also drives Coach IA + CEO analysis)
  const [rankingYear, setRankingYear] = useState(now.getFullYear());
  // Default to August (month 7 zero-based) since that's when metas were configured
  const [rankingMonth, setRankingMonth] = useState(7);
  const [rankingGoals, setRankingGoals] = useState<Array<{ vendedor: string; meta_valor: number; meta_semanal: number; bonus_semanal: number; canal: string }>>([]);

  // Magento BI States
  const [magentoVitals, setMagentoVitals] = useState({ gross: 0, net: 0, ticket: 0, conversion: 0 });
  const [magentoChartData, setMagentoChartData] = useState<any[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [abandonedCarts, setAbandonedCarts] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [competitors, setCompetitors] = useState<any[]>([]);
  const [productImages, setProductImages] = useState<Record<string, string>>({});
  const [competitorsCollapsed, setCompetitorsCollapsed] = useState<boolean>(true);
  const [competitorsPageSize, setCompetitorsPageSize] = useState<string>("10");
  const [competitorsSearch, setCompetitorsSearch] = useState<string>("");
  const [rfmGroups, setRfmGroups] = useState<Record<string, any[]>>({
    "Campeões": [],
    "Em Risco": [],
    "Novos Promissores": []
  });
  const [loadingBI, setLoadingBI] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const { data, error } = await supabase
          .from("seller_goals")
          .select("vendedor, meta_valor, meta_semanal, bonus_semanal, canal")
          .eq("mes", rankingMonth + 1)
          .eq("ano", rankingYear);
        if (error) throw error;
        setRankingGoals((data as any[]) || []);
      } catch (err) {
        // Silently handle error - ranking goals non-critical for page load
      }
    };
    load();
  }, [rankingMonth, rankingYear]);

  const rankingPeriodLabel = `${MONTHS[rankingMonth]} ${rankingYear}`;
  const rankingDateFromStr = format(new Date(rankingYear, rankingMonth, 1), "yyyy-MM-dd");
  const rankingDateToStr = format(endOfMonth(new Date(rankingYear, rankingMonth, 1)), "yyyy-MM-dd");

  const rankingVendasFiltered = useMemo(() => {
    let result = allData.filter((d) => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < rankingDateFromStr || date > rankingDateToStr) return false;
      if (d.categoria === "Interna") return false;
      return d.status === "Faturada";
    });
    if (selectedSeller !== "__all__") result = result.filter((d) => d.vendedora === selectedSeller);
    return result;
  }, [allData, rankingDateFromStr, rankingDateToStr, selectedSeller]);

  const filteredRankingGoals = useMemo(() => {
    if (selectedSeller === "__all__") return rankingGoals;
    return rankingGoals.filter((g) => g.vendedor === selectedSeller);
  }, [rankingGoals, selectedSeller]);

  // AI comparison period (personalizado)
  const defaultCompareFrom = new Date(now.getFullYear() - 1, now.getMonth(), 1);
  const defaultCompareTo = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
  const [compareYear, setCompareYear] = useState(now.getFullYear() - 1);
  const [compareFrom, setCompareFrom] = useState<Date>(defaultCompareFrom);
  const [compareTo, setCompareTo] = useState<Date>(defaultCompareTo);

  const handleCompareYearChange = useCallback((year: number) => {
    setCompareYear(year);
    setCompareFrom((prev) => shiftDateToYear(prev, year));
    setCompareTo((prev) => shiftDateToYear(prev, year));
  }, []);

  useEffect(() => {
    const loadGoalsAndCommissions = async () => {
      try {
        const month = filterMode === "month" ? selectedMonth + 1 : customFrom.getMonth() + 1;
        const year = filterMode === "month" ? selectedYear : customFrom.getFullYear();
        const startDate = filterMode === "month"
          ? format(new Date(selectedYear, selectedMonth, 1), "yyyy-MM-dd")
          : format(customFrom, "yyyy-MM-dd");
        const endDate = filterMode === "month"
          ? format(endOfMonth(new Date(selectedYear, selectedMonth, 1)), "yyyy-MM-dd")
          : format(customTo, "yyyy-MM-dd");

        const [goalsRes, commRes] = await Promise.all([
          supabase.from("seller_goals").select("vendedor, meta_valor, meta_semanal, bonus_semanal, canal").eq("mes", month).eq("ano", year),
          supabase.from("commission_rates").select("vendedor, canal, percentual, pct_start, pct_media, pct_top, pct_bonus"),
        ]);

        if (goalsRes.error) throw goalsRes.error;
        if (commRes.error) throw commRes.error;

        setSellerGoals((goalsRes.data as any[]) || []);
        setCommissionRates((commRes.data as any[]) || []);

        const allFreight: any[] = [];
        let frFrom = 0;
        while (true) {
          const { data, error } = await supabase
            .from("freight_records")
            .select("numero_nf, empresa, valor_frete_cliente, valor_pago_transportadora, data_emissao, canal, created_at")
            .gte("data_emissao", startDate)
            .lte("data_emissao", endDate)
            .range(frFrom, frFrom + 999);
          if (error) throw error;
          if (!data || data.length === 0) break;
          allFreight.push(...data);
          frFrom += 1000;
          if (data.length < 1000) break;
        }

        const deduped = new Map<string, any>();
        for (const r of allFreight) {
          if (r.canal === "Interna" || (r.numero_nf || "").startsWith("SHEET-")) continue;
          const key = `${r.numero_nf}::${r.empresa}`;
          const existing = deduped.get(key);
          if (!existing || r.created_at > existing.created_at) {
            deduped.set(key, r);
          }
        }
        const dedupedList = Array.from(deduped.values());
        const receita = dedupedList.reduce((s, r) => s + (r.valor_frete_cliente || 0), 0);
        const custo = dedupedList.reduce((s, r) => s + (r.valor_pago_transportadora || 0), 0);
        setFreightProfit({ receita, custo });
      } catch (err) {
        console.error("Error loading goals and commissions:", err);
      }
    };
    loadGoalsAndCommissions();
  }, [filterMode, selectedMonth, selectedYear, customFrom, customTo]);

  // Load Magento BI Data
  useEffect(() => {
    const fetchBIData = async () => {
      setLoadingBI(true);
      try {
        const start = filterMode === "month" ? startOfMonth(new Date(selectedYear, selectedMonth, 1)) : customFrom;
        const end = filterMode === "month" ? endOfMonth(new Date(selectedYear, selectedMonth, 1)) : customTo;
        const fromStr = start.toISOString();
        const toStr = end.toISOString();

        const { data: orders } = await supabase.from("magento_orders")
          .select("*")
          .gte("order_date", fromStr)
          .lte("order_date", toStr);

        if (orders) {
          const gross = orders.reduce((acc, o) => acc + Number(o.total_amount || 0), 0);
          const discounts = orders.reduce((acc, o) => acc + Number(o.discount_amount || 0), 0);
          const net = gross - discounts;
          setMagentoVitals({
            gross,
            net,
            ticket: orders.length > 0 ? net / orders.length : 0,
            conversion: 2.4
          });

          const daily: Record<string, number> = {};
          orders.forEach(o => {
            const d = format(new Date(o.order_date), "dd/MM");
            daily[d] = (daily[d] || 0) + Number(o.total_amount || 0);
          });
          setMagentoChartData(Object.entries(daily).map(([name, value]) => ({ name, value })));

          const coupMap: Record<string, any> = {};
          orders.filter(o => o.coupon_code).forEach(o => {
            const code = o.coupon_code.toUpperCase();
            if (!coupMap[code]) coupMap[code] = { code, count: 0, discount: 0 };
            coupMap[code].count++;
            coupMap[code].discount += Number(o.discount_amount || 0);
          });
          setCoupons(Object.values(coupMap).sort((a, b) => b.discount - a.discount));

          const customers: Record<string, any> = {};
          orders.forEach(o => {
            if (!o.customer_id) return;
            if (!customers[o.customer_id]) {
              customers[o.customer_id] = { id: o.customer_id, email: o.customer_email, count: 0, total: 0, last: o.order_date };
            }
            customers[o.customer_id].count++;
            customers[o.customer_id].total += Number(o.total_amount);
            if (new Date(o.order_date) > new Date(customers[o.customer_id].last)) {
              customers[o.customer_id].last = o.order_date;
            }
          });
          
          const custArray = Object.values(customers);
          setRfmGroups({
            "Campeões": custArray.filter((c: any) => c.count >= 3 && c.total > 500),
            "Em Risco": custArray.filter((c: any) => {
              const diffDays = (new Date().getTime() - new Date(c.last).getTime()) / (1000 * 360 * 60 * 24);
              return diffDays > 30 && c.total > 200;
            }),
            "Novos Promissores": custArray.filter((c: any) => c.count === 1 && c.total > 300)
          });
        }

        const { data: carts } = await supabase.from("magento_abandoned_carts")
          .select("*")
          .gte("created_at", fromStr)
          .lte("created_at", toStr);
        setAbandonedCarts(carts || []);

        const allInv: any[] = [];
        let invFrom = 0;
        const invBatchSize = 1000;
        
        while (true) {
          const { data: invBatch, error: invError } = await supabase
            .from("magento_inventory")
            .select("*")
            .range(invFrom, invFrom + invBatchSize - 1);
            
          if (invError) throw invError;
          if (!invBatch || invBatch.length === 0) break;
          
          allInv.push(...invBatch);
          if (invBatch.length < invBatchSize) break;
          invFrom += invBatchSize;
        }

        if (allInv.length > 0) {
          setInventory(allInv.map(i => {
            const v = 0.5; // Mock velocity for now
            const daysLeft = v > 0 ? i.qty / v : 999;
            return { ...i, velocity: v, daysLeft };
          }));
        }

        const { data: comp } = await supabase.from("magento_competitor_prices").select("*");
        setCompetitors(comp || []);

        // Fetch product thumbnails from google_feed_products for the monitored SKUs
        const compSkus = Array.from(new Set((comp || []).map((c: any) => String(c.sku || "").trim()).filter(Boolean)));
        if (compSkus.length > 0) {
          const { data: feed } = await supabase
            .from("google_feed_products")
            .select("product_id,image_link")
            .in("product_id", compSkus);
          const map: Record<string, string> = {};
          (feed || []).forEach((f: any) => {
            if (f?.product_id && f?.image_link) map[String(f.product_id)] = String(f.image_link);
          });
          setProductImages(map);
        }

        // Fetch top sellers based on orders in the period
        const { data: topItems } = await supabase
          .from("magento_order_items")
          .select("sku, qty_ordered")
          .gte("created_at", fromStr)
          .lte("created_at", toStr);
          
        if (topItems) {
          const skuSales: Record<string, number> = {};
          topItems.forEach(item => {
            skuSales[item.sku] = (skuSales[item.sku] || 0) + Number(item.qty_ordered || 0);
          });
          const topSkus = Object.entries(skuSales)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 100)
            .map(([sku]) => sku);
          setTopSellersSkus(new Set(topSkus));
          
          // Update inventory items with real velocity if possible
          setInventory(prev => prev.map(item => {
            const salesCount = skuSales[item.sku] || 0;
            const velocity = salesCount / 30; // Average per day over 30 days (rough estimate)
            const daysLeft = velocity > 0 ? item.qty / velocity : 999;
            return { ...item, velocity: Number(velocity.toFixed(2)), daysLeft };
          }));
        }

      } catch (error) {
        console.error("Magento BI Error:", error);
      } finally {
        setLoadingBI(false);
      }
    };

    fetchBIData();
  }, [filterMode, selectedYear, selectedMonth, customFrom, customTo]);

  const handleDeleteCompetitor = async (id: string) => {
    try {
      const { error } = await supabase.from("magento_competitor_prices").delete().eq("id", id);
      if (error) throw error;
      setCompetitors(prev => prev.filter(c => c.id !== id));
      toast({ title: "Monitoramento removido com sucesso" });
    } catch (error: any) {
      toast({ title: "Erro ao remover", description: error.message, variant: "destructive" });
    }
  };

  const handleSaveCompetitor = async () => {
    try {
      if (!editingCompetitor) return;
      const { error } = await supabase.from("magento_competitor_prices").upsert({
        id: editingCompetitor.id,
        sku: editingCompetitor.sku,
        product_name: editingCompetitor.product_name,
        our_price: editingCompetitor.our_price,
        competitor_price: editingCompetitor.competitor_price,
        competitor_url: editingCompetitor.competitor_url,
      });
      if (error) throw error;
      
      const { data } = await supabase.from("magento_competitor_prices").select("*");
      setCompetitors(data || []);
      
      setIsEditDialogOpen(false);
      setEditingCompetitor(null);
      toast({ title: "Dados salvos com sucesso" });
    } catch (error: any) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    }
  };

  const filteredInventory = useMemo(() => {
    let result = inventory;
    
    // Search
    if (inventorySearch) {
      const s = inventorySearch.toLowerCase();
      result = result.filter(i => 
        (i.sku || "").toLowerCase().includes(s) || 
        (i.product_name || "").toLowerCase().includes(s)
      );
    }
    
    // Filters
    if (inventoryFilter === "critical") {
      result = result.filter(i => i.daysLeft < 7 && i.qty > 0);
    } else if (inventoryFilter === "high_velocity") {
      // Products in topSellersSkus OR sort by velocity
      result = result.filter(i => topSellersSkus.has(i.sku) || i.velocity > 0);
      result = [...result].sort((a, b) => b.velocity - a.velocity);
    } else if (inventoryFilter === "attention") {
      result = result.filter(i => i.daysLeft >= 7 && i.daysLeft < 30 && i.qty > 0);
    } else if (inventoryFilter === "out_of_stock") {
      result = result.filter(i => i.qty <= 0);
    } else if (inventoryFilter === "top_sales") {
      result = result.filter(i => topSellersSkus.has(i.sku));
    }
    
    return result;
  }, [inventory, inventorySearch, inventoryFilter]);

  // Reset day filter when period changes
  useEffect(() => { setSelectedDayFilter(null); }, [filterMode, selectedYear, selectedMonth, customFrom, customTo]);

  const { dateFromStr, dateToStr } = useMemo(() => {
    if (filterMode === "month") {
      const start = new Date(selectedYear, selectedMonth, 1);
      const end = endOfMonth(start);
      return { dateFromStr: format(start, "yyyy-MM-dd"), dateToStr: format(end, "yyyy-MM-dd") };
    }
    return { dateFromStr: format(customFrom, "yyyy-MM-dd"), dateToStr: format(customTo, "yyyy-MM-dd") };
  }, [filterMode, selectedYear, selectedMonth, customFrom, customTo]);

  const dateFiltered = useMemo(() =>
    allData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < dateFromStr || date > dateToStr) return false;
      if (d.categoria === "Interna") return false;
      return true;
    }),
  [allData, dateFromStr, dateToStr]);

  const filtered = useMemo(() => {
    let result = dateFiltered;
    if (selectedSeller !== "__all__") result = result.filter(d => d.vendedora === selectedSeller);
    if (selectedDayFilter) result = result.filter(d => d.data_pedido?.substring(8, 10) === selectedDayFilter.padStart(2, "0"));
    return result;
  }, [dateFiltered, selectedSeller, selectedDayFilter]);

  // Data without day filter — used for the daily chart so all days remain visible
  const filteredNoDayFilter = useMemo(() => {
    if (selectedSeller === "__all__") return dateFiltered;
    return dateFiltered.filter(d => d.vendedora === selectedSeller);
  }, [dateFiltered, selectedSeller]);

  // List of unique sellers for dropdown
  const availableSellers = useMemo(() => {
    const sellers = new Set<string>();
    sellerGoals.forEach(g => sellers.add(g.vendedor));
    dateFiltered.forEach(d => { if (d.vendedora) sellers.add(d.vendedora); });
    return Array.from(sellers).sort();
  }, [sellerGoals, dateFiltered]);

  // Filter goals by selected seller
  const filteredGoals = useMemo(() => {
    if (selectedSeller === "__all__") return sellerGoals;
    return sellerGoals.filter(g => g.vendedor === selectedSeller);
  }, [sellerGoals, selectedSeller]);

  const getValor = (d: SalesOrder) => (d.valor_sem_frete ?? d.valor_total ?? 0);
  const totalFaturada = filtered.filter(d => d.status === "Faturada").reduce((s, d) => s + getValor(d), 0);
  const totalCancelada = filtered.filter(d => d.status === "Cancelada").reduce((s, d) => s + getValor(d), 0);
  const totalDevolvida = filtered.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((s, d) => s + getValor(d), 0);
  const totalCalculada = filtered.filter(d => d.status === "Calculada").reduce((s, d) => s + getValor(d), 0);
  const totalGeral = totalFaturada + totalCancelada + totalDevolvida + totalCalculada;
  const totalVendas = totalFaturada;
  const faturadas = filtered.filter(d => d.status === "Faturada");
  const numPedidos = new Set(faturadas.map(d => d.numero_pedido).filter(Boolean)).size;
  const numClientes = new Set(faturadas.map(d => d.cliente).filter(Boolean)).size;
  const ticketMedio = numPedidos > 0 ? totalVendas / numPedidos : 0;

  const todayStr = todayViewDate;
  const vendaHoje = allData
    .filter(d => d.data_pedido?.substring(0, 10) === todayStr && d.status === "Faturada" && d.categoria !== "Interna")
    .reduce((s, d) => s + getValor(d), 0);
  const pedidosHoje = new Set(allData.filter(d => d.data_pedido?.substring(0, 10) === todayStr && d.status === "Faturada" && d.categoria !== "Interna").map(d => d.numero_pedido)).size;

  const todayBreakdown = useMemo(() => {
    const todaySales = allData.filter(d => d.data_pedido?.substring(0, 10) === todayStr && d.status === "Faturada" && d.categoria !== "Interna");
    const map: Record<string, Record<string, number>> = {};
    todaySales.forEach(d => {
      const seller = d.vendedora || "N/A";
      const setor = d.categoria || "Sem setor";
      if (!map[seller]) map[seller] = {};
      map[seller][setor] = (map[seller][setor] || 0) + getValor(d);
    });
    const allSetores = [...new Set(todaySales.map(d => d.categoria || "Sem setor"))].sort();
    const rows = Object.entries(map)
      .map(([vendedor, setores]) => ({ vendedor, total: Object.values(setores).reduce((a, b) => a + b, 0), setores }))
      .sort((a, b) => b.total - a.total);
    return { rows, allSetores };
  }, [allData, todayStr]);


  const vendasFiltered = filtered.filter(d => d.status === "Faturada");

  const prevVendasFiltered = useMemo(() => {
    const prevDateFrom = dateFromStr.replace(/^\d{4}/, String(parseInt(dateFromStr.substring(0, 4)) - 1));
    const prevDateTo = dateToStr.replace(/^\d{4}/, String(parseInt(dateToStr.substring(0, 4)) - 1));
    return allData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < prevDateFrom || date > prevDateTo) return false;
      if (d.categoria === "Interna") return false;
      if (["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)) return false;
      return true;
    });
  }, [allData, dateFromStr, dateToStr]);

  const byVendedora = Object.entries(
    vendasFiltered.reduce((acc, d) => { const k = d.vendedora || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value }));

  const byCanal = Object.entries(
    vendasFiltered.filter(d => d.categoria && d.categoria.trim() !== "" && d.categoria !== "Interna").reduce((acc, d) => { const k = d.categoria!; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));

  const byDia = (() => {
    const map: Record<number, { faturada: number; cancelada: number; devInteg: number; devParc: number }> = {};
    filteredNoDayFilter.forEach(d => {
      const day = parseInt(d.data_pedido?.substring(8, 10) || "0");
      if (day === 0) return;
      if (!map[day]) map[day] = { faturada: 0, cancelada: 0, devInteg: 0, devParc: 0 };
      const val = getValor(d);
      if (d.status === "Cancelada") map[day].cancelada += val;
      else if (d.status === "Dev. Integ." || d.status === "Devolvida") map[day].devInteg += val;
      else if (d.status === "Dev. Parc.") map[day].devParc += val;
      else if (d.status === "Faturada") map[day].faturada += val;
    });
    return Object.entries(map)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([day, v]) => ({ day: `${day}`, ...v, total: v.faturada - v.cancelada - v.devInteg - v.devParc }));
  })();

  const byTipoCliente = Object.entries(
    vendasFiltered.reduce((acc, d) => { const k = d.tipo_cliente || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));

  const byEmpresa = Object.entries(
    vendasFiltered.reduce((acc, d) => { const k = d.empresa || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));

  const periodLabel = filterMode === "month"
    ? `${MONTHS[selectedMonth]} ${selectedYear}`
    : `${format(customFrom, "dd/MM/yyyy")} — ${format(customTo, "dd/MM/yyyy")}`;

  // ---- Coach IA de Vendas ----
  const handleCoachAnalysis = useCallback(async () => {
    const canProceed = await consumeToken();
    if (!canProceed) return;
    logAction("ai_report", "Coach IA de Vendas (Ritmo)", "/war-room");
    setCoachLoading(true);
    setCoachAnalysis("");
    try {
      const today = new Date();
      const currentDay = getDate(today);
      const totalDays = getDaysInMonth(new Date(rankingYear, rankingMonth));
      const daysElapsed = (rankingYear === today.getFullYear() && rankingMonth === today.getMonth())
        ? currentDay
        : totalDays;
      const daysRemaining = Math.max(0, totalDays - daysElapsed);

      const sellers = filteredRankingGoals.map(goal => {
        const vendedorSales = rankingVendasFiltered.filter(d =>
          d.status === "Faturada" &&
          d.vendedora === goal.vendedor &&
          (!goal.canal || goal.canal === "" || d.categoria === goal.canal)
        );
        const realizado = vendedorSales.reduce((s, d) => s + getValor(d), 0);
        const pct = goal.meta_valor > 0 ? Math.round((realizado / goal.meta_valor) * 100) : 0;
        const dailyAvg = daysElapsed > 0 ? realizado / daysElapsed : 0;
        const projected = dailyAvg * totalDays;
        return {
          vendedor: goal.vendedor, canal: goal.canal || "Geral",
          meta: goal.meta_valor, realizado, pct,
          mediadiaria: Math.round(dailyAvg), projecao: Math.round(projected),
          diasRestantes: daysRemaining, vaiBater: projected >= goal.meta_valor,
          falta: Math.max(0, goal.meta_valor - realizado),
        };
      });

      const session = (await supabase.auth.getSession()).data.session;
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/analyze-seller-pace`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json", 
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          ...(session?.access_token && { "X-Client-Info": "supabase-js", "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify({ sellers, nicho: coachNicho || undefined }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "Erro desconhecido" }));
        throw new Error(err.error || `Erro ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error("Stream indisponível");
      const decoder = new TextDecoder();
      let textBuffer = "";
      let fullText = "";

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
            if (content) { fullText += content; setCoachAnalysis(fullText); }
          } catch { /* partial */ }
        }
      }
    } catch (err: any) {
      console.error("Coach analysis error:", err);
      toast({ title: "Erro na análise do Coach", description: err.message, variant: "destructive" });
    } finally {
      setCoachLoading(false);
    }
  }, [filteredRankingGoals, rankingVendasFiltered, rankingYear, rankingMonth, coachNicho]);

  // ---- CEO Team Analysis ----
  const handleCeoAnalysis = useCallback(async () => {
    const canProceed = await consumeToken();
    if (!canProceed) return;
    logAction("ai_report", "Análise CEO Equipe", "/war-room");
    setCeoLoading(true);
    setCeoAnalysis("");
    try {
      const today = new Date();
      const currentDay = getDate(today);
      const totalDays = getDaysInMonth(new Date(rankingYear, rankingMonth));
      const daysElapsed = (rankingYear === today.getFullYear() && rankingMonth === today.getMonth())
        ? currentDay
        : totalDays;
      const daysRemaining = Math.max(0, totalDays - daysElapsed);

      // Build previous period date range for historical comparison
      const prevYear = rankingYear - 1;
      const prevDateFrom = format(new Date(prevYear, rankingMonth, 1), "yyyy-MM-dd");
      const prevDateTo = format(endOfMonth(new Date(prevYear, rankingMonth, 1)), "yyyy-MM-dd");
      const prevPeriodLabel = `${MONTHS[rankingMonth]} ${prevYear}`;
      const prevPeriodSales = allData.filter(d => {
        const date = d.data_pedido?.substring(0, 10);
        return date && date >= prevDateFrom && date <= prevDateTo && d.status === "Faturada" && d.categoria !== "Interna";
      });

      const getValorSemFrete = (d: SalesOrder) => d.valor_sem_frete ?? 0;
      const normalizeText = (value?: string | null) => (value || "").trim().toLowerCase();

      const goalsBySellerChannel = new Map<string, (typeof filteredRankingGoals)[number]>();
      filteredRankingGoals
        .filter((goal) => (goal.meta_valor || 0) > 0)
        .forEach((goal) => {
          const channelKey = normalizeText(goal.canal);
          const key = `${goal.vendedor}::${channelKey}`;
          const existing = goalsBySellerChannel.get(key);
          if (!existing || (goal.meta_valor || 0) > (existing.meta_valor || 0)) {
            goalsBySellerChannel.set(key, goal);
          }
        });

      const uniqueGoals = Array.from(goalsBySellerChannel.values());
      const sellersWithSpecificChannel = new Set(
        uniqueGoals
          .filter((goal) => normalizeText(goal.canal) !== "")
          .map((goal) => goal.vendedor),
      );

      const sellers = uniqueGoals
        .filter((goal) => {
          const normalizedCanal = normalizeText(goal.canal);
          return normalizedCanal !== "" || !sellersWithSpecificChannel.has(goal.vendedor);
        })
        .map((goal) => {
          const normalizedCanal = normalizeText(goal.canal);
          const vendedorSales = rankingVendasFiltered.filter((d) =>
            d.status === "Faturada" &&
            d.vendedora === goal.vendedor &&
            d.categoria !== "Interna",
          );

          const canalSales = normalizedCanal
            ? vendedorSales.filter((d) =>
                normalizeText(d.categoria) === normalizedCanal || normalizeText(d.canal) === normalizedCanal,
              )
            : vendedorSales;

          const realizado = canalSales.reduce((s, d) => s + getValorSemFrete(d), 0);
          const pct = goal.meta_valor > 0 ? Math.round((realizado / goal.meta_valor) * 100) : 0;
          const dailyAvg = daysElapsed > 0 ? realizado / daysElapsed : 0;
          const projected = dailyAvg * totalDays;

          const prevSalesBySeller = prevPeriodSales.filter((d) => d.vendedora === goal.vendedor && d.categoria !== "Interna");
          const prevCanalSales = normalizedCanal
            ? prevSalesBySeller.filter((d) =>
                normalizeText(d.categoria) === normalizedCanal || normalizeText(d.canal) === normalizedCanal,
              )
            : prevSalesBySeller;

          const realizadoAnterior = prevCanalSales.reduce((s, d) => s + getValorSemFrete(d), 0);
          const crescimento = realizadoAnterior > 0
            ? Math.round(((realizado - realizadoAnterior) / realizadoAnterior) * 100)
            : null;

          return {
            vendedor: goal.vendedor,
            canal: goal.canal?.trim() || "Geral",
            meta: goal.meta_valor,
            realizado,
            pct,
            mediadiaria: Math.round(dailyAvg),
            projecao: Math.round(projected),
            diasRestantes: daysRemaining,
            vaiBater: projected >= goal.meta_valor,
            falta: Math.max(0, goal.meta_valor - realizado),
            realizadoAnterior,
            crescimentoPct: crescimento,
            periodoAnterior: prevPeriodLabel,
          };
        });

      const session = (await supabase.auth.getSession()).data.session;
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/analyze-ceo-team`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json", 
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          ...(session?.access_token && { "X-Client-Info": "supabase-js", "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify({ sellers, periodLabel: rankingPeriodLabel, freightProfit: { receita: freightProfit.receita, custo: freightProfit.custo, lucro: freightProfit.receita - freightProfit.custo } }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "Erro desconhecido" }));
        throw new Error(err.error || `Erro ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error("Stream indisponível");
      const decoder = new TextDecoder();
      let textBuffer = "";
      let fullText = "";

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
            if (content) { fullText += content; setCeoAnalysis(fullText); }
          } catch { /* partial */ }
        }
      }
    } catch (err: any) {
      console.error("CEO analysis error:", err);
      toast({ title: "Erro na análise CEO", description: err.message, variant: "destructive" });
    } finally {
      setCeoLoading(false);
    }
  }, [filteredRankingGoals, rankingVendasFiltered, allData, rankingYear, rankingMonth, rankingPeriodLabel, freightProfit]);

  const byFormaPagto = Object.entries(
    vendasFiltered.reduce((acc, d) => { const k = d.forma_pagto || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));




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


  const handleAiAnalysis = useCallback(async () => {
    const canProceed = await consumeToken();
    if (!canProceed) return;
    logAction("ai_report", "Análise IA War Room", "/war-room");
    setAiLoading(true);
    setAiAnalysis("");
    try {
      const currentPeriod = {
        periodo: periodLabel,
        faturada: totalFaturada, cancelada: totalCancelada, devolvida: totalDevolvida,
        vendas_liquido: totalVendas, num_pedidos: numPedidos, num_clientes: numClientes,
        ticket_medio: ticketMedio,
        por_vendedor: byVendedora.slice(0, 10),
        por_empresa: byEmpresa,
        por_canal: byCanal,
        por_tipo_cliente: byTipoCliente,
      };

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
      const prevFaturada = prevFiltered.filter(d => d.status === "Faturada").reduce((s, d) => s + getValor(d), 0);
      const prevCancelada = prevFiltered.filter(d => d.status === "Cancelada").reduce((s, d) => s + getValor(d), 0);
      const prevDevolvida = prevFiltered.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((s, d) => s + getValor(d), 0);
      const prevVendas = prevFaturada + prevCancelada;
      const prevPedidos = new Set(prevFiltered.map(d => d.numero_pedido).filter(Boolean)).size;
      const prevVendasF = prevFiltered.filter(d => !["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status));
      const prevByVendedor = Object.entries(
        prevVendasF.reduce((acc, d) => { const k = d.vendedora || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
      ).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value }));

      const previousPeriod = {
        periodo: `${format(compStart, "dd/MM/yyyy")} a ${format(compEnd, "dd/MM/yyyy")}`,
        faturada: prevFaturada, cancelada: prevCancelada, devolvida: prevDevolvida,
        vendas_liquido: prevVendas, num_pedidos: prevPedidos,
        por_vendedor: prevByVendedor,
      };

      const session = (await supabase.auth.getSession()).data.session;
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/analyze-sales`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json", 
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          ...(session?.access_token && { "X-Client-Info": "supabase-js", "Authorization": `Bearer ${session.access_token}` })
        },
        body: JSON.stringify({ currentPeriod, previousPeriod, periodLabel }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "Erro desconhecido" }));
        throw new Error(err.error || `Erro ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error("Stream indisponível");
      const decoder = new TextDecoder();
      let textBuffer = "";
      let fullText = "";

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
            if (content) { fullText += content; setAiAnalysis(fullText); }
          } catch { /* partial */ }
        }
      }
    } catch (err: any) {
      console.error("AI analysis error:", err);
      toast({ title: "Erro na análise IA", description: err.message, variant: "destructive" });
    } finally {
      setAiLoading(false);
    }
  }, [allData, periodLabel, compareFrom, compareTo, totalFaturada, totalCancelada, totalDevolvida, totalVendas, numPedidos, numClientes, ticketMedio, byVendedora, byEmpresa, byCanal, byTipoCliente]);

  const rankingByChannel = useMemo(() => {
    const periodStart = new Date(rankingYear, rankingMonth, 1);
    const periodEnd = endOfMonth(periodStart);
    const today = new Date();
    const totalDays = Math.max(1, Math.ceil((periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)) + 1);
    const daysElapsed = Math.max(
      1,
      Math.min(totalDays, Math.ceil((Math.min(today.getTime(), periodEnd.getTime()) - periodStart.getTime()) / (1000 * 60 * 60 * 24)) + 1),
    );

    const currentWeekStartRaw = startOfWeek(today, { weekStartsOn: 1 });
    const currentWeekEndRaw = addDays(currentWeekStartRaw, 5);
    const currentWeekStart = currentWeekStartRaw < periodStart ? periodStart : currentWeekStartRaw;
    const currentWeekEnd = currentWeekEndRaw > periodEnd ? periodEnd : currentWeekEndRaw;
    const currentWeekStartStr = format(currentWeekStart, "yyyy-MM-dd");
    const currentWeekEndStr = format(currentWeekEnd, "yyyy-MM-dd");

    const goalsBySellerChannel = new Map<string, (typeof filteredRankingGoals)[number]>();
    filteredRankingGoals
      .filter((goal) => (goal.meta_valor || 0) > 0)
      .forEach((goal) => {
        const channelKey = (goal.canal || "").trim().toLowerCase();
        const key = `${goal.vendedor}::${channelKey}`;
        const existing = goalsBySellerChannel.get(key);

        if (!existing || (goal.meta_valor || 0) > (existing.meta_valor || 0)) {
          goalsBySellerChannel.set(key, goal);
        }
      });

    return Array.from(goalsBySellerChannel.values())
      .map((goal) => {
        const vendedorSales = rankingVendasFiltered.filter((sale) => sale.vendedora === goal.vendedor);
        const normalizedCanal = (goal.canal || "").trim().toLowerCase();
        const canalSales = normalizedCanal
          ? vendedorSales.filter((sale) => {
              const categoria = (sale.categoria || "").trim().toLowerCase();
              const canal = (sale.canal || "").trim().toLowerCase();
              return categoria === normalizedCanal || canal === normalizedCanal;
            })
          : vendedorSales;

        const faturado = canalSales
          .filter((sale) => sale.status === "Faturada")
          .reduce((sum, sale) => sum + getValor(sale), 0);
        const realizado = faturado;

        const meta = goal.meta_valor || 0;
        const pct = meta > 0 ? Math.round((realizado / meta) * 100) : 0;
        const falta = Math.max(0, meta - realizado);

        const dailyAvg = realizado / daysElapsed;
        const projected = dailyAvg * totalDays;
        const projectedPct = meta > 0 ? Math.round((projected / meta) * 100) : 0;

        const weekSales = canalSales.filter((sale) => {
          const date = sale.data_pedido?.substring(0, 10);
          if (!date) return false;
          return date >= currentWeekStartStr && date <= currentWeekEndStr && sale.status === "Faturada";
        });
        const weekReal = weekSales.reduce((sum, sale) => sum + getValor(sale), 0);
        const weekMeta = goal.meta_semanal || 0;
        const weekPct = weekMeta > 0 ? Math.round((weekReal / weekMeta) * 100) : 0;
        const willHit = projectedPct >= 100;

        return {
          vendedor: goal.vendedor,
          canal: goal.canal || "Geral",
          meta: meta,
          realizado: realizado,
          pct: pct,
          falta: falta,
          mediadiaria: Math.round(dailyAvg),
          projecao: Math.round(projected),
          diasRestantes: Math.max(0, totalDays - daysElapsed),
          vaiBater: willHit,
          weekReal: weekReal,
          weekPct: weekPct
        };
      })
      .sort((a, b) => b.pct - a.pct);
  }, [filteredRankingGoals, rankingVendasFiltered, rankingYear, rankingMonth]);

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <DashboardHeader title="War Room" subtitle="Visão Executiva & Controle de Operações" />
          
          {/* Action Bar & Filters */}
          <div className="flex flex-col gap-4 mb-6">
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl border border-border bg-card shadow-sm">
              <div className="flex flex-wrap items-center gap-4">
                {/* Date Filter */}
                <div className="flex items-center gap-2">
                  <Select value={filterMode} onValueChange={(v: FilterMode) => setFilterMode(v)}>
                    <SelectTrigger className="w-[140px] bg-secondary/50 font-mono text-sm h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="month">Mês Fechado</SelectItem>
                      <SelectItem value="custom">Personalizado</SelectItem>
                    </SelectContent>
                  </Select>
                  {filterMode === "month" ? (
                    <div className="flex items-center gap-2">
                      <Select value={selectedMonth.toString()} onValueChange={v => setSelectedMonth(Number(v))}>
                        <SelectTrigger className="w-[130px] bg-secondary/50 font-mono text-sm h-10">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTHS.map((m, i) => (
                            <SelectItem key={i} value={i.toString()}>{m}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select value={selectedYear.toString()} onValueChange={v => setSelectedYear(Number(v))}>
                        <SelectTrigger className="w-[90px] bg-secondary/50 font-mono text-sm h-10">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {YEARS.map((y) => (
                            <SelectItem key={y} value={y.toString()}>{y}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button variant="outline" className="w-[130px] justify-start text-left font-mono text-sm bg-secondary/50 h-10">
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {format(customFrom, "dd/MM/yyyy")}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar mode="single" selected={customFrom} onSelect={(d) => d && setCustomFrom(d)} />
                        </PopoverContent>
                      </Popover>
                      <span className="text-muted-foreground">Até</span>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button variant="outline" className="w-[130px] justify-start text-left font-mono text-sm bg-secondary/50 h-10">
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {format(customTo, "dd/MM/yyyy")}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar mode="single" selected={customTo} onSelect={(d) => d && setCustomTo(d)} />
                        </PopoverContent>
                      </Popover>
                    </div>
                  )}
                </div>

                {/* Seller Filter */}
                {canSeeAll && (
                  <div className="flex items-center gap-2">
                    <Select value={selectedSeller} onValueChange={setSelectedSeller}>
                      <SelectTrigger className="w-[180px] bg-secondary/50 font-mono text-sm h-10">
                        <SelectValue placeholder="Vendedor (Todos)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">Todos os Vendedores</SelectItem>
                        {availableSellers.map(s => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              
              <div className="flex items-center gap-2">
                <Button onClick={() => loadData(true)} variant="outline" size="sm" disabled={syncing} className="gap-2">
                  {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  Atualizar
                </Button>
              </div>
            </div>
          </div>

          <Tabs defaultValue="vendas" className="space-y-6">
            <TabsList className="bg-secondary/50 border border-border flex flex-wrap h-auto gap-1 p-1">
              <TabsTrigger value="vendas">Visão de Vendas</TabsTrigger>
              <TabsTrigger value="metas">Ranking e Metas</TabsTrigger>
              <TabsTrigger value="ia">Análises IA</TabsTrigger>
              <TabsTrigger value="magento">Validação Magento</TabsTrigger>
            </TabsList>

            {/* TAB: VISÃO DE VENDAS */}
            <TabsContent value="vendas" className="space-y-6">
               <BusinessHealthCard />

               <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card className="bg-card shadow-sm border-border">
                    <CardContent className="p-6">
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="text-sm font-medium text-muted-foreground">Faturamento (Líquido)</p>
                          <h3 className="text-2xl font-bold text-foreground mt-1">{formatCurrency(totalFaturada)}</h3>
                        </div>
                        <div className="p-2 bg-primary/10 rounded-lg"><DollarSign className="w-5 h-5 text-primary" /></div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-card shadow-sm border-border">
                    <CardContent className="p-6">
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="text-sm font-medium text-muted-foreground">Ticket Médio</p>
                          <h3 className="text-2xl font-bold text-foreground mt-1">{formatCurrency(ticketMedio)}</h3>
                        </div>
                        <div className="p-2 bg-accent/10 rounded-lg"><Tag className="w-5 h-5 text-accent" /></div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-card shadow-sm border-border">
                    <CardContent className="p-6">
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="text-sm font-medium text-muted-foreground">Total de Pedidos</p>
                          <h3 className="text-2xl font-bold text-foreground mt-1">{numPedidos}</h3>
                        </div>
                        <div className="p-2 bg-blue-500/10 rounded-lg"><ShoppingCart className="w-5 h-5 text-blue-500" /></div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-card shadow-sm border-border">
                    <CardContent className="p-6">
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="text-sm font-medium text-muted-foreground">Cancelado / Devolvido</p>
                          <h3 className="text-2xl font-bold text-destructive mt-1">{formatCurrency(totalCancelada + totalDevolvida)}</h3>
                        </div>
                        <div className="p-2 bg-destructive/10 rounded-lg"><AlertTriangle className="w-5 h-5 text-destructive" /></div>
                      </div>
                    </CardContent>
                  </Card>
               </div>

               <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <Card className="lg:col-span-2 shadow-sm border-border">
                    <CardHeader>
                      <CardTitle className="text-sm font-bold uppercase text-muted-foreground">Evolução Diária</CardTitle>
                    </CardHeader>
                    <CardContent className="h-[300px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={byDia}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                          <XAxis dataKey="day" tick={{ fontSize: 12 }} />
                          <YAxis tickFormatter={(val) => `R$ ${val / 1000}k`} tick={{ fontSize: 12 }} />
                          <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(val)} />
                          <Bar dataKey="faturada" fill="hsl(var(--primary))" name="Faturado" radius={[4,4,0,0]} />
                          <Bar dataKey="cancelada" fill="hsl(var(--destructive))" name="Cancelado" radius={[4,4,0,0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>

                  <Card className="shadow-sm border-border">
                    <CardHeader>
                      <CardTitle className="text-sm font-bold uppercase text-muted-foreground">Faturamento por Canal</CardTitle>
                    </CardHeader>
                    <CardContent className="h-[300px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={byCanal} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} innerRadius={60} paddingAngle={2}>
                            {byCanal.map((_, index) => <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />)}
                          </Pie>
                          <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(val)} />
                        </PieChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>
               </div>

               <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Card className="shadow-sm border-border">
                    <CardHeader>
                      <CardTitle className="text-sm font-bold uppercase text-muted-foreground">Top Vendedores</CardTitle>
                    </CardHeader>
                    <CardContent className="h-[300px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={byVendedora} layout="vertical" margin={{ left: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                          <XAxis type="number" tickFormatter={(val) => `R$ ${val / 1000}k`} tick={{ fontSize: 12 }} />
                          <YAxis dataKey="name" type="category" tick={{ fontSize: 12 }} width={100} />
                          <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(val)} />
                          <Bar dataKey="value" fill="hsl(var(--accent))" name="Faturado" radius={[0,4,4,0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>

                  <Card className="shadow-sm border-border">
                    <CardHeader>
                      <CardTitle className="text-sm font-bold uppercase text-muted-foreground">Métodos de Pagamento</CardTitle>
                    </CardHeader>
                    <CardContent className="h-[300px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={byFormaPagto} layout="vertical" margin={{ left: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                          <XAxis type="number" tickFormatter={(val) => `R$ ${val / 1000}k`} tick={{ fontSize: 12 }} />
                          <YAxis dataKey="name" type="category" tick={{ fontSize: 12 }} width={120} />
                          <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(val)} />
                          <Bar dataKey="value" fill="hsl(var(--primary))" name="Faturado" radius={[0,4,4,0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </CardContent>
                  </Card>
               </div>
            </TabsContent>

            {/* TAB: RANKING E METAS */}
            <TabsContent value="metas" className="space-y-6">
              <Card className="shadow-sm border-border">
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-lg font-bold">Ranking de Vendas ({MONTHS[rankingMonth]} {rankingYear})</CardTitle>
                    <CardDescription>Acompanhamento de metas e projeções</CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Vendedor</TableHead>
                          <TableHead>Canal</TableHead>
                          <TableHead className="text-right">Meta</TableHead>
                          <TableHead className="text-right">Realizado</TableHead>
                          <TableHead className="text-right">%</TableHead>
                          <TableHead className="text-right">Falta</TableHead>
                          <TableHead className="text-right">Média Diária</TableHead>
                          <TableHead className="text-right">Projeção</TableHead>
                          <TableHead className="text-center">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {rankingByChannel.map((item, idx) => (
                          <TableRow key={idx}>
                            <TableCell className="font-bold">{item.vendedor}</TableCell>
                            <TableCell>{item.canal}</TableCell>
                            <TableCell className="text-right">{formatCurrencyShort(item.meta)}</TableCell>
                            <TableCell className="text-right text-primary font-bold">{formatCurrencyShort(item.realizado)}</TableCell>
                            <TableCell className="text-right">
                              <Badge variant={item.pct >= 100 ? "default" : "secondary"}>{item.pct}%</Badge>
                            </TableCell>
                            <TableCell className="text-right text-destructive">{formatCurrencyShort(item.falta)}</TableCell>
                            <TableCell className="text-right">{formatCurrencyShort(item.mediadiaria)}</TableCell>
                            <TableCell className="text-right font-bold">{formatCurrencyShort(item.projecao)}</TableCell>
                            <TableCell className="text-center">
                              {item.vaiBater ? (
                                <span className="text-emerald-500 font-bold">Bate Meta</span>
                              ) : (
                                <span className="text-rose-500 font-bold">Em Risco</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB: ANÁLISES IA */}
            <TabsContent value="ia" className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Coach IA */}
                <Card className="shadow-sm border-border">
                  <CardHeader>
                    <CardTitle className="text-lg font-bold flex items-center gap-2">
                      <Zap className="w-5 h-5 text-accent" /> Coach de Vendas (IA)
                    </CardTitle>
                    <CardDescription>Análise tática do ritmo de vendas individual</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex gap-2">
                      <Input placeholder="Ex: Foco em linha de produtos X..." value={coachNicho} onChange={e => setCoachNicho(e.target.value)} />
                      <Button onClick={handleCoachAnalysis} disabled={coachLoading} className="shrink-0">
                        {coachLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Brain className="w-4 h-4 mr-2" />}
                        Analisar Ritmo
                      </Button>
                    </div>
                    {coachAnalysis && (
                      <div className="p-4 rounded-xl bg-secondary/30 border border-border prose prose-sm dark:prose-invert max-w-none">
                        <ReactMarkdown>{coachAnalysis}</ReactMarkdown>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* CEO Analysis */}
                <Card className="shadow-sm border-border">
                  <CardHeader>
                    <CardTitle className="text-lg font-bold flex items-center gap-2">
                      <Building2 className="w-5 h-5 text-primary" /> Análise Executiva (CEO)
                    </CardTitle>
                    <CardDescription>Visão macro e estratégica da equipe</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <Button onClick={handleCeoAnalysis} disabled={ceoLoading} className="w-full">
                      {ceoLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Activity className="w-4 h-4 mr-2" />}
                      Gerar Report Executivo
                    </Button>
                    {ceoAnalysis && (
                      <div className="p-4 rounded-xl bg-secondary/30 border border-border prose prose-sm dark:prose-invert max-w-none">
                        <ReactMarkdown>{ceoAnalysis}</ReactMarkdown>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* TAB: VALIDAÇÃO MAGENTO */}
            <TabsContent value="magento" className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                <Card className="bg-card shadow-sm border-border">
                  <CardContent className="p-6">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-sm font-medium text-muted-foreground">Vendas Magento (Líquido)</p>
                        <h3 className="text-2xl font-bold text-foreground mt-1">{formatCurrency(magentoVitals.net)}</h3>
                      </div>
                      <div className="p-2 bg-primary/10 rounded-lg"><ShoppingCart className="w-5 h-5 text-primary" /></div>
                    </div>
                  </CardContent>
                </Card>
                <Card className="bg-card shadow-sm border-border">
                  <CardContent className="p-6">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-sm font-medium text-muted-foreground">Ticket Médio (Magento)</p>
                        <h3 className="text-2xl font-bold text-foreground mt-1">{formatCurrency(magentoVitals.ticket)}</h3>
                      </div>
                      <div className="p-2 bg-accent/10 rounded-lg"><Tag className="w-5 h-5 text-accent" /></div>
                    </div>
                  </CardContent>
                </Card>
                <Card className="bg-card shadow-sm border-border">
                  <CardContent className="p-6">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-sm font-medium text-muted-foreground">Carrinhos Abandonados</p>
                        <h3 className="text-2xl font-bold text-destructive mt-1">{abandonedCarts.length}</h3>
                      </div>
                      <div className="p-2 bg-destructive/10 rounded-lg"><AlertTriangle className="w-5 h-5 text-destructive" /></div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="shadow-sm border-border">
                  <CardHeader>
                    <CardTitle className="text-lg font-bold">Evolução Magento</CardTitle>
                  </CardHeader>
                  <CardContent className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={magentoChartData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis tickFormatter={(val) => `R$ ${val / 1000}k`} tick={{ fontSize: 12 }} />
                        <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(val)} />
                        <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fill="hsl(var(--primary)/0.2)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                <Card className="shadow-sm border-border">
                  <CardHeader>
                    <CardTitle className="text-lg font-bold">Top Cupons</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Cupom</TableHead>
                          <TableHead className="text-right">Usos</TableHead>
                          <TableHead className="text-right">Desconto Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {coupons.slice(0, 5).map((c, i) => (
                          <TableRow key={i}>
                            <TableCell className="font-bold">{c.code}</TableCell>
                            <TableCell className="text-right">{c.count}</TableCell>
                            <TableCell className="text-right text-rose-500">{formatCurrency(c.discount)}</TableCell>
                          </TableRow>
                        ))}
                        {coupons.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={3} className="text-center text-muted-foreground">Nenhum cupom utilizado</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </AnimatedPage>
      </main>
    </div>
  );
};

export default WarRoomPage;
