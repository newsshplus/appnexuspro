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
        const willHit = projectedPct >= 100;

        const weekSales = canalSales.filter((sale) => {
          const date = sale.data_pedido?.substring(0, 10);
          if (!date) return false;
          return date >= currentWeekStartStr && date <= currentWeekEndStr && sale.status === "Faturada";
        });
        const weekReal = weekSales.reduce((sum, sale) => sum + getValor(sale), 0);
        const weekMeta = goal.meta_semanal || 0;
        const weekPct = weekMeta > 0 ? Math.round((weekReal / weekMeta) * 100) : 0;

        const commissionMatch = commissionRates.find(
          (comm) =>
            comm.vendedor === goal.vendedor &&
            (comm.canal || "").trim().toLowerCase() === normalizedCanal,
        );
        const defaultCommission = commissionRates.find(
          (comm) => comm.vendedor === goal.vendedor && !(comm.canal || "").trim(),
        );
        const comm = commissionMatch || defaultCommission;

        const allTiers = [
          { name: "Start", threshold: 60, commRate: comm?.pct_start || 0 },
          { name: "Média", threshold: 80, commRate: comm?.pct_media || 0 },
          { name: "Top", threshold: 100, commRate: comm?.pct_top || 0 },
          { name: "Bônus", threshold: 101, commRate: (comm?.pct_top || 0) + (comm?.pct_bonus || 0) },
        ];
        const tiers = allTiers.filter((tier) => tier.commRate > 0);
        const displayTiers = allTiers;

        const getTier = (pctValue: number, tierList = tiers) => {
          for (let index = tierList.length - 1; index >= 0; index -= 1) {
            if (pctValue >= tierList[index].threshold) {
              return { ...tierList[index], index };
            }
          }
          return null;
        };

        const currentTier = getTier(pct);
        const displayTier = getTier(pct, displayTiers);
        const projectedTier = getTier(projectedPct, displayTiers);
        const commPct = currentTier?.commRate || 0;
        const comissaoValor = commPct > 0 ? realizado * (commPct / 100) : 0;

        const weeklyPeriods: Array<{ atingiu: boolean }> = [];
        let rollingWeekStart = startOfWeek(periodStart, { weekStartsOn: 1 });
        while (rollingWeekStart <= periodEnd) {
          const rollingWeekEnd = addDays(rollingWeekStart, 5);
          const weekRangeStart = rollingWeekStart < periodStart ? periodStart : rollingWeekStart;
          const weekRangeEnd = rollingWeekEnd > periodEnd ? periodEnd : rollingWeekEnd;

          if (weekRangeStart <= weekRangeEnd) {
            const rangeStartStr = format(weekRangeStart, "yyyy-MM-dd");
            const rangeEndStr = format(weekRangeEnd, "yyyy-MM-dd");
            const weekRangeReal = canalSales
              .filter((sale) => {
                const date = sale.data_pedido?.substring(0, 10);
                if (!date) return false;
                return date >= rangeStartStr && date <= rangeEndStr && sale.status === "Faturada";
              })
              .reduce((sum, sale) => sum + getValor(sale), 0);

            weeklyPeriods.push({
              atingiu: weekMeta > 0 && weekRangeReal >= weekMeta,
            });
          }

          rollingWeekStart = addDays(rollingWeekStart, 7);
        }

        const bonusSemanal = goal.bonus_semanal || 0;
        const semanasAtingidas = weeklyPeriods.filter((week) => week.atingiu).length;
        const totalBonusSemanal = bonusSemanal * semanasAtingidas;

        return {
          key: `${goal.vendedor}-${normalizedCanal || "geral"}`,
          vendedor: goal.vendedor,
          canal: goal.canal || "Geral",
          meta,
          realizado,
          pct,
          falta,
          weekMeta,
          weekReal,
          weekPct,
          projected,
          projectedPct,
          willHit,
          tiers,
          currentTier,
          displayTier,
          projectedTier,
          commPct,
          comissaoValor,
          bonusSemanal,
          semanasAtingidas,
          totalBonusSemanal,
          valorTotalPagar: comissaoValor + totalBonusSemanal,
        };
      })
      .sort((a, b) => b.realizado - a.realizado);
  }, [filteredRankingGoals, rankingVendasFiltered, commissionRates, rankingYear, rankingMonth]);

  const unifiedPayoutRows = useMemo(
    () => [...rankingByChannel].sort((a, b) => b.valorTotalPagar - a.valorTotalPagar),
    [rankingByChannel],
  );

  return (
    <div className="flex h-screen bg-background overflow-hidden font-sans">
      <AppSidebar />
      <div className="flex-1 overflow-auto bg-background/50 backdrop-blur-3xl lg:pl-0">
        <div className="lg:hidden h-16" /> {/* Spacer for MobileHeader */}
        
        <AnimatedPage>
          <div className="max-w-[1600px] mx-auto p-4 sm:p-6 lg:p-10 space-y-8">
          <DashboardHeader title="Sales War Room" subtitle={`Dados em tempo real — ${periodLabel}`} />
          <BusinessHealthCard />
          <div className="flex flex-wrap items-center gap-2 -mt-4 mb-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => syncFromSheet(false)}
              disabled={sheetSyncing || !sheetUrl.trim()}
              className="flex-1 sm:flex-none gap-1.5 font-mono text-xs h-10 border-primary/30 hover:bg-primary/5"
            >
              {sheetSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Sincronizar Vendas
            </Button>
            <div className="flex-1 sm:flex-none">
              <ExportPageButton targetId="warroom-content" filename="war-room" />
            </div>
          </div>

          <div id="warroom-content" className="space-y-6 sm:space-y-8">

            {/* Filters */}
            <AnimatedCard delay={0.03} hover={false} className="rounded-xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-col xl:flex-row xl:items-end gap-4">
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Modo</label>
                  <div className="flex rounded-lg border border-border overflow-hidden">
                    <button onClick={() => setFilterMode("month")}
                      className={cn("px-4 py-2.5 text-sm font-mono transition-colors", filterMode === "month" ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground hover:bg-secondary/80")}>
                      Mês/Ano
                    </button>
                    <button onClick={() => setFilterMode("custom")}
                      className={cn("px-4 py-2.5 text-sm font-mono transition-colors", filterMode === "custom" ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground hover:bg-secondary/80")}>
                      Personalizado
                    </button>
                  </div>
                </div>

                {filterMode === "month" ? (
                  <>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Ano</label>
                      <select value={selectedYear} onChange={e => setSelectedYear(Number(e.target.value))}
                        className="px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground focus:ring-1 focus:ring-primary">
                        {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Mês</label>
                      <select value={selectedMonth} onChange={e => setSelectedMonth(Number(e.target.value))}
                        className="px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground focus:ring-1 focus:ring-primary">
                        {MONTHS.map((m, i) => <option key={i} value={i}>{m}</option>)}
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Data Início</label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button variant="outline" className={cn("w-[170px] justify-start text-left font-mono text-sm h-10")}>
                            <CalendarIcon className="mr-2 h-4 w-4" />{format(customFrom, "dd/MM/yyyy")}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar mode="single" selected={customFrom} onSelect={(d) => d && setCustomFrom(d)} initialFocus className="p-3 pointer-events-auto" />
                        </PopoverContent>
                      </Popover>
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Data Fim</label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button variant="outline" className={cn("w-[170px] justify-start text-left font-mono text-sm h-10")}>
                            <CalendarIcon className="mr-2 h-4 w-4" />{format(customTo, "dd/MM/yyyy")}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar mode="single" selected={customTo} onSelect={(d) => d && setCustomTo(d)} initialFocus className="p-3 pointer-events-auto" />
                        </PopoverContent>
                      </Popover>
                    </div>
                  </>
                )}

                {canSeeAll && (
                  <div>
                    <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Vendedor</label>
                    <select
                      value={selectedSeller}
                      onChange={e => setSelectedSeller(e.target.value)}
                      className="px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground focus:ring-1 focus:ring-primary"
                    >
                      <option value="__all__">Todos</option>
                      {availableSellers.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex-1 xl:flex-none w-full xl:w-auto mt-2 xl:mt-0 flex gap-2">
                  <button 
                    onClick={() => syncFromMagento()} 
                    disabled={magentoSyncing}
                    className="w-full xl:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-mono border border-primary hover:bg-primary/90 disabled:opacity-50 transition-all shadow-sm"
                  >
                    {magentoSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    <span>Sincronizar Período</span>
                  </button>
                  <button 
                    onClick={() => syncFromMagento("2024-01-01")} 
                    disabled={magentoSyncing}
                    className="w-full xl:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-secondary text-foreground text-sm font-mono border border-border hover:bg-secondary/80 disabled:opacity-50 transition-all shadow-sm"
                  >
                    Tudo
                  </button>
                </div>

                <button onClick={() => { void loadData(true); toast({ title: "Dados atualizados" }); }}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-secondary text-foreground text-sm font-mono border border-border hover:bg-secondary/80">
                  <RefreshCw className="w-4 h-4" /> Atualizar Local
                </button>
              </div>
            </AnimatedCard>

            {allData.length === 0 && !loading ? (
              <AnimatedCard delay={0.1} className="rounded-lg border border-border bg-card p-16 text-center">
                <BarChart3 className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                <p className="text-sm font-mono text-muted-foreground">Nenhum dado encontrado para o período selecionado.</p>
              </AnimatedCard>
            ) : filtered.length === 0 && allData.length > 0 ? (
              <AnimatedCard delay={0.1} className="rounded-lg border border-border bg-card p-16 text-center">
                <BarChart3 className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                <p className="text-sm font-mono text-muted-foreground">Nenhum dado encontrado para o período selecionado.</p>
              </AnimatedCard>
            ) : (
              <>
                {/* Venda do Dia */}
                <AnimatedCard delay={0.02} className="rounded-xl border-2 border-primary/30 bg-gradient-to-r from-primary/5 to-accent/5 p-5 cursor-pointer hover:border-primary/60 transition-colors"
                  onClick={() => setShowTodayBreakdown(prev => !prev)}>
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <CalendarIcon className="w-4 h-4 text-primary" />
                        <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                          {todayViewDate === format(new Date(), "yyyy-MM-dd") ? "Venda de Hoje" : "Venda do Dia"} — {format(new Date(todayViewDate + "T00:00:00"), "dd/MM/yyyy")}
                        </span>
                        <input
                          type="date"
                          value={todayViewDate}
                          max={format(new Date(), "yyyy-MM-dd")}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => { e.stopPropagation(); if (e.target.value) setTodayViewDate(e.target.value); }}
                          className="text-[11px] font-mono bg-background/60 border border-border rounded px-2 py-1 text-foreground"
                        />
                        {todayViewDate !== format(new Date(), "yyyy-MM-dd") && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setTodayViewDate(format(new Date(), "yyyy-MM-dd")); }}
                            className="text-[10px] font-mono uppercase text-primary hover:underline"
                          >
                            Hoje
                          </button>
                        )}
                      </div>
                      <div className="text-2xl sm:text-3xl lg:text-4xl font-mono font-bold text-primary">{formatCurrency(vendaHoje)}</div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <span className="text-[10px] font-mono text-muted-foreground uppercase">Pedidos</span>
                        <div className="text-xl font-mono font-bold text-foreground">{pedidosHoje}</div>
                      </div>
                      {showTodayBreakdown ? <ChevronUp className="w-5 h-5 text-muted-foreground" /> : <ChevronDown className="w-5 h-5 text-muted-foreground" />}
                    </div>
                  </div>
                </AnimatedCard>

                {showTodayBreakdown && todayBreakdown.rows.length > 0 && (
                  <AnimatedCard delay={0.05} hover={false} className="rounded-xl border border-border bg-card p-4 sm:p-6 overflow-x-auto scrollbar-thin scrollbar-thumb-border">
                    <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Detalhamento por Vendedor e Setor — {todayViewDate === format(new Date(), "yyyy-MM-dd") ? "Hoje" : format(new Date(todayViewDate + "T00:00:00"), "dd/MM/yyyy")}</h4>
                    <table className="w-full text-xs font-mono min-w-[500px]">
                      <thead>
                        <tr className="border-b border-border text-[10px] uppercase">
                          <th className="text-left py-2 px-2 text-muted-foreground">Vendedor</th>
                          {todayBreakdown.allSetores.map(s => (
                            <th key={s} className="text-right py-2 px-2 text-muted-foreground">{s}</th>
                          ))}
                          <th className="text-right py-2 px-2 text-muted-foreground font-bold">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {todayBreakdown.rows.map(row => (
                          <tr key={row.vendedor} className="border-b border-border/50 hover:bg-muted/30">
                            <td className="py-2 px-2 text-foreground font-semibold truncate max-w-[140px]">{row.vendedor}</td>
                            {todayBreakdown.allSetores.map(s => (
                              <td key={s} className="text-right py-2 px-2 text-muted-foreground">
                                {row.setores[s] ? formatCurrency(row.setores[s]) : "—"}
                              </td>
                            ))}
                            <td className="text-right py-2 px-2 text-primary font-bold">{formatCurrency(row.total)}</td>
                          </tr>
                        ))}
                        <tr className="border-t-2 border-primary/30">
                          <td className="py-2 px-2 text-foreground font-bold">TOTAL</td>
                          {todayBreakdown.allSetores.map(s => {
                            const setorTotal = todayBreakdown.rows.reduce((sum, r) => sum + (r.setores[s] || 0), 0);
                            return <td key={s} className="text-right py-2 px-2 text-foreground font-bold">{setorTotal > 0 ? formatCurrency(setorTotal) : "—"}</td>;
                          })}
                          <td className="text-right py-2 px-2 text-primary font-bold">{formatCurrency(todayBreakdown.rows.reduce((s, r) => s + r.total, 0))}</td>
                        </tr>
                      </tbody>
                    </table>
                  </AnimatedCard>
                )}

                {/* KPIs - 2 rows of 3 + Projection */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {(() => {
                    // Top sellers for cancelada
                    const canceladaBySeller = filtered.filter(d => d.status === "Cancelada").reduce((acc, d) => {
                      const k = d.vendedora || "N/A";
                      acc[k] = (acc[k] || 0) + getValor(d);
                      return acc;
                    }, {} as Record<string, number>);
                    const topCancelada = Object.entries(canceladaBySeller).sort((a, b) => b[1] - a[1]).slice(0, 3);

                    // Top sellers for devolvida
                    const devolvidaBySeller = filtered.filter(d => ["Devolvida", "Dev. Integ.", "Dev. Parc."].includes(d.status)).reduce((acc, d) => {
                      const k = d.vendedora || "N/A";
                      acc[k] = (acc[k] || 0) + getValor(d);
                      return acc;
                    }, {} as Record<string, number>);
                    const topDevolvida = Object.entries(devolvidaBySeller).sort((a, b) => b[1] - a[1]).slice(0, 3);

                    const kpis = [
                      { title: "Faturada (S/Frete)", value: formatCurrency(totalFaturada), icon: <DollarSign className="w-5 h-5" />, color: "text-accent", sellers: null, subtitle: `${faturadas.length} itens faturados` },
                      { title: "Cancelada", value: formatCurrency(totalCancelada), icon: <BarChart3 className="w-5 h-5" />, color: "text-destructive", sellers: topCancelada, subtitle: null },
                      { title: "Devoluções", value: formatCurrency(totalDevolvida), icon: <RefreshCw className="w-5 h-5" />, color: "text-destructive", sellers: topDevolvida, subtitle: null },
                      { title: "Lucro Transportes", value: formatCurrency(freightProfit.receita - freightProfit.custo), icon: <Truck className="w-5 h-5" />, color: "text-primary", sellers: null, subtitle: `Receita ${formatCurrency(freightProfit.receita)} − Custo ${formatCurrency(freightProfit.custo)} • ${numPedidos} pedidos • ${numClientes} clientes` },
                    ];

                    return kpis.map((kpi, i) => (
                      <AnimatedCard key={kpi.title} delay={i * 0.03} className="rounded-xl border border-border bg-card p-4 sm:p-5">
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-[10px] sm:text-xs font-mono uppercase tracking-widest text-muted-foreground">{kpi.title}</span>
                          <div className={`p-1.5 rounded-lg bg-primary/10 ${kpi.color}`}>{kpi.icon}</div>
                        </div>
                        <div className={`text-lg sm:text-2xl lg:text-3xl font-mono font-bold ${kpi.color} break-all`}>{kpi.value}</div>
                        {kpi.subtitle && (
                          <p className="text-[10px] font-mono text-muted-foreground mt-1">{kpi.subtitle}</p>
                        )}
                        {kpi.sellers && kpi.sellers.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {kpi.sellers.map(([name, val]) => (
                              <div key={name} className="flex items-center justify-between text-[10px] font-mono">
                                <span className="text-muted-foreground truncate max-w-[60%]">{name}</span>
                                <span className={`font-bold ${kpi.color}`}>{formatCurrency(val)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </AnimatedCard>
                    ));
                  })()}
                </div>

                {/* Devoluções e Cancelamentos por Vendedor */}
                {(() => {
                  const devCancelOrders = filtered.filter(d =>
                    ["Devolvida", "Dev. Integ.", "Dev. Parc.", "Cancelada"].includes(d.status)
                  );
                  if (devCancelOrders.length === 0) return null;

                  const bySellerDev: Record<string, { cancelado: number; devolvido: number; orders: SalesOrder[] }> = {};
                  devCancelOrders.forEach(d => {
                    const seller = d.vendedora || "N/A";
                    if (!bySellerDev[seller]) bySellerDev[seller] = { cancelado: 0, devolvido: 0, orders: [] };
                    const val = getValor(d);
                    if (d.status === "Cancelada") {
                      bySellerDev[seller].cancelado += val;
                    } else {
                      bySellerDev[seller].devolvido += val;
                    }
                    bySellerDev[seller].orders.push(d);
                  });

                  const sortedDev = Object.entries(bySellerDev).sort((a, b) => (b[1].cancelado + b[1].devolvido) - (a[1].cancelado + a[1].devolvido));

                  return (
                    <AnimatedCard delay={0.1} hover={false} className="rounded-xl border border-border bg-card p-6">
                      <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2 mb-5">
                        <AlertTriangle className="w-5 h-5 text-destructive" /> Devoluções e Cancelamentos por Vendedor
                      </h3>
                      <div className="space-y-2">
                        {sortedDev.map(([seller, data]) => {
                          const total = data.cancelado + data.devolvido;
                          const isExpanded = expandedDevSeller === seller;
                          return (
                            <div key={seller} className="border border-border rounded-lg overflow-hidden">
                              <button
                                onClick={() => setExpandedDevSeller(isExpanded ? null : seller)}
                                className="w-full flex items-center justify-between px-4 py-3 hover:bg-secondary/30 transition-colors text-left"
                              >
                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                  <span className="font-mono font-bold text-sm text-foreground truncate">{seller}</span>
                                  <div className="flex items-center gap-3 text-xs font-mono">
                                    {data.cancelado > 0 && (
                                      <span className="text-destructive">Canc: {formatCurrency(data.cancelado)}</span>
                                    )}
                                    {data.devolvido > 0 && (
                                      <span className="text-amber-500">Dev: {formatCurrency(data.devolvido)}</span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="font-mono font-bold text-sm text-destructive">{formatCurrency(total)}</span>
                                  <span className="text-xs font-mono text-muted-foreground">{data.orders.length} NF(s)</span>
                                  {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                                </div>
                              </button>
                              {isExpanded && (
                                <div className="border-t border-border bg-secondary/10 overflow-x-auto scrollbar-thin scrollbar-thumb-border">
                                  <table className="w-full text-xs font-mono min-w-[600px]">
                                    <thead>
                                      <tr className="text-[10px] uppercase text-muted-foreground border-b border-border/50">
                                        <th className="text-left px-4 py-2">Pedido</th>
                                        <th className="text-left px-4 py-2">Data</th>
                                        <th className="text-left px-4 py-2">Cliente</th>
                                        <th className="text-left px-4 py-2">Status</th>
                                        <th className="text-right px-4 py-2">Valor S/Frete</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {data.orders
                                        .sort((a, b) => (b.data_pedido || "").localeCompare(a.data_pedido || ""))
                                        .map(order => (
                                        <tr key={order.id} className="border-b border-border/30 hover:bg-secondary/20">
                                          <td className="px-4 py-2 text-foreground">{order.numero_pedido}</td>
                                          <td className="px-4 py-2 text-muted-foreground">
                                            {order.data_pedido ? format(new Date(order.data_pedido + "T00:00:00"), "dd/MM/yyyy") : "—"}
                                          </td>
                                          <td className="px-4 py-2 text-muted-foreground truncate max-w-[200px]">{order.cliente}</td>
                                          <td className="px-4 py-2">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                              order.status === "Cancelada"
                                                ? "bg-destructive/15 text-destructive"
                                                : "bg-amber-500/15 text-amber-500"
                                            }`}>
                                              {order.status}
                                            </span>
                                          </td>
                                          <td className="px-4 py-2 text-right text-destructive font-bold">
                                            {formatCurrency(getValor(order))}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <div className="mt-4 pt-3 border-t border-border flex justify-between text-sm font-mono">
                        <span className="text-muted-foreground">Total Geral</span>
                        <span className="text-destructive font-bold">{formatCurrency(sortedDev.reduce((s, [, d]) => s + d.cancelado + d.devolvido, 0))}</span>
                      </div>
                    </AnimatedCard>
                  );
                })()}

                {/* Projeção de Faturamento */}
                {(() => {
                  const periodStart = filterMode === "month" ? new Date(selectedYear, selectedMonth, 1) : customFrom;
                  const periodEnd = filterMode === "month" ? endOfMonth(periodStart) : customTo;
                  const today = new Date();
                  const totalDays = Math.max(1, Math.ceil((periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)) + 1);
                  const daysElapsed = Math.max(1, Math.min(totalDays, Math.ceil((Math.min(today.getTime(), periodEnd.getTime()) - periodStart.getTime()) / (1000 * 60 * 60 * 24)) + 1));
                  const daysRemaining = Math.max(0, totalDays - daysElapsed);
                  const dailyAvg = totalVendas / daysElapsed;
                  const projectedTotal = dailyAvg * totalDays;
                  const projectedPct = totalVendas > 0 ? Math.round((projectedTotal / totalVendas) * 100) : 0;
                  const totalMetas = sellerGoals.reduce((s, g) => s + (g.meta_valor || 0), 0);
                  const metaPct = totalMetas > 0 ? Math.round((projectedTotal / totalMetas) * 100) : 0;

                  return (
                    <AnimatedCard delay={0.09} hover={false} className="rounded-xl border border-border bg-gradient-to-r from-card to-primary/5 p-5 sm:p-6">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                        <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                          <TrendingUpIcon className="w-5 h-5 text-primary" /> Projeção de Faturamento — {periodLabel}
                        </h3>
                        <span className="text-xs font-mono text-muted-foreground">{daysElapsed} dias corridos • {daysRemaining} restantes</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                        <div>
                          <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">Realizado</p>
                          <p className="text-lg sm:text-xl font-mono font-bold text-foreground">{formatCurrency(totalVendas)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">Média Diária</p>
                          <p className="text-lg sm:text-xl font-mono font-bold text-primary">{formatCurrency(dailyAvg)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">Projeção Mês</p>
                          <p className="text-lg sm:text-xl font-mono font-bold text-accent">{formatCurrency(projectedTotal)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">{totalMetas > 0 ? "% Meta Total" : "Crescimento"}</p>
                          <p className={`text-lg sm:text-xl font-mono font-bold ${totalMetas > 0 ? (metaPct >= 100 ? "text-accent" : metaPct >= 80 ? "text-primary" : "text-destructive") : "text-primary"}`}>
                            {totalMetas > 0 ? `${metaPct}%` : `${projectedPct}%`}
                          </p>
                        </div>
                      </div>
                      {totalMetas > 0 && (
                        <div className="mt-4">
                          <div className="flex justify-between text-xs font-mono text-muted-foreground mb-1">
                            <span>Meta Total: {formatCurrency(totalMetas)}</span>
                            <span>{metaPct}%</span>
                          </div>
                          <div className="w-full h-3 rounded-full bg-muted overflow-hidden">
                            <div className={`h-full rounded-full transition-all duration-500 ${metaPct >= 100 ? "bg-accent" : metaPct >= 80 ? "bg-primary" : "bg-destructive"}`} style={{ width: `${Math.min(metaPct, 100)}%` }} />
                          </div>
                        </div>
                      )}
                    </AnimatedCard>
                  );
                })()}

                {/* Vendas por Dia - Hero Chart */}
                <AnimatedCard delay={0.12} hover={false} className="rounded-xl border border-border bg-card p-6">
                  <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4">Valor S/Frete por Dia</h3>
                  <div className="flex flex-wrap gap-4 mb-4">
                    {(() => {
                      const totF = byDia.reduce((s, d) => s + d.faturada, 0);
                      const totC = byDia.reduce((s, d) => s + d.cancelada, 0);
                      const totDI = byDia.reduce((s, d) => s + d.devInteg, 0);
                      const totDP = byDia.reduce((s, d) => s + d.devParc, 0);
                      return (
                        <>
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-accent/10">
                            <span className="w-3 h-3 rounded-full bg-accent" />
                            <span className="text-xs font-mono text-muted-foreground">Faturada</span>
                             <span className="text-sm font-mono font-bold text-accent">{formatCurrency(totF)}</span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-destructive/10">
                            <span className="w-3 h-3 rounded-full bg-destructive" />
                            <span className="text-xs font-mono text-muted-foreground">Cancelada</span>
                            <span className="text-sm font-mono font-bold text-destructive">{formatCurrency(totC)}</span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border" style={{ backgroundColor: "hsl(45 80% 55% / 0.1)" }}>
                            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "hsl(45 80% 55%)" }} />
                            <span className="text-xs font-mono text-muted-foreground">Dev. Integral</span>
                            <span className="text-sm font-mono font-bold" style={{ color: "hsl(45 80% 55%)" }}>{formatCurrency(totDI)}</span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border" style={{ backgroundColor: "hsl(280 60% 55% / 0.1)" }}>
                            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "hsl(280 60% 55%)" }} />
                            <span className="text-xs font-mono text-muted-foreground">Dev. Parcial</span>
                            <span className="text-sm font-mono font-bold" style={{ color: "hsl(280 60% 55%)" }}>{formatCurrency(totDP)}</span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-primary/10">
                            <span className="w-3 h-3 rounded-full bg-primary" />
                            <span className="text-xs font-mono text-muted-foreground">Lucro Transp.</span>
                            <span className="text-sm font-mono font-bold text-primary">{formatCurrency(freightProfit.receita - freightProfit.custo)}</span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                  {selectedDayFilter && (
                    <div className="flex items-center gap-2 mb-3">
                      <span className="text-xs font-mono text-primary">Filtrando: dia {selectedDayFilter}</span>
                      <button onClick={() => setSelectedDayFilter(null)} className="text-xs text-muted-foreground hover:text-foreground underline">Limpar</button>
                    </div>
                  )}
                  <ResponsiveContainer width="100%" height={360}>
                    <BarChart data={byDia} onClick={(chartData: any) => {
                      if (!chartData?.activePayload?.[0]) return;
                      const clickedDay = chartData.activePayload[0].payload.day;
                      setSelectedDayFilter(prev => prev === clickedDay ? null : clickedDay);
                    }} className="cursor-pointer">
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="day" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} tickFormatter={formatCurrencyShort} width={90} />
                      <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                      <Bar dataKey="faturada" stackId="a" fill="hsl(var(--accent))" name="Faturada" />
                      <Bar dataKey="cancelada" stackId="b" fill="hsl(var(--destructive))" name="Cancelada" />
                      <Bar dataKey="devInteg" stackId="b" fill="hsl(45 80% 55%)" name="Dev. Integral" />
                      <Bar dataKey="devParc" stackId="b" fill="hsl(280 60% 55%)" name="Dev. Parcial" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </AnimatedCard>

                {/* Canal (Pie) + PJ/PF */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <AnimatedCard delay={0.16} hover={false} className="rounded-xl border border-border bg-card p-6">
                    <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-5 flex items-center gap-2">
                      <ShoppingCart className="w-4 h-4 text-primary" />Venda por Canal
                    </h3>
                    <div className="flex items-center gap-6">
                      <ResponsiveContainer width="50%" height={260}>
                        <PieChart>
                          <Pie data={byCanal.slice(0, 8)} cx="50%" cy="50%" innerRadius={55} outerRadius={100} dataKey="value" strokeWidth={2} stroke="hsl(var(--card))">
                            {byCanal.slice(0, 8).map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                          </Pie>
                          <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="space-y-2.5 flex-1">
                        {(() => {
                          const totalCanal = byCanal.reduce((s, c) => s + c.value, 0);
                          return byCanal.slice(0, 8).map((c, i) => {
                            const pct = totalCanal > 0 ? ((c.value / totalCanal) * 100).toFixed(1) : "0";
                            return (
                              <div key={c.name} className="flex items-center gap-2.5 text-sm">
                                <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                                <span className="font-mono text-muted-foreground truncate flex-1">{c.name}</span>
                                <span className="font-mono text-foreground font-bold">{pct}%</span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  </AnimatedCard>

                  <AnimatedCard delay={0.18} hover={false} className="rounded-xl border border-border bg-card p-6">
                    <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                      <Users className="w-4 h-4 text-primary" />Valor PJ / PF
                    </h3>
                    {(() => {
                      const validItems = byTipoCliente.filter(tc => tc.name && tc.name !== "N/A" && tc.name.trim() !== "");
                      const totalTipo = validItems.reduce((s, t) => s + t.value, 0);
                      const maxVal = validItems.length > 0 ? Math.max(...validItems.map(t => t.value)) : 1;
                      const labelMap: Record<string, string> = { "PJ": "Jurídica", "PF": "Física", "Jurídica": "Jurídica", "Física": "Física" };
                      return validItems.length > 0 ? (
                        <div className="space-y-4">
                          {validItems.map(tc => {
                            const pct = totalTipo > 0 ? ((tc.value / totalTipo) * 100).toFixed(1) : "0.0";
                            const barW = maxVal > 0 ? Math.max((tc.value / maxVal) * 100, 8) : 8;
                            const label = labelMap[tc.name] || tc.name;
                            return (
                              <div key={tc.name}>
                                <div className="flex items-center gap-3 mb-1.5">
                                  <span className="text-sm font-mono text-muted-foreground w-20 shrink-0">{label}</span>
                                  <div className="flex-1 h-8 bg-secondary/50 rounded-lg overflow-hidden relative">
                                    <div className="h-full bg-primary/80 rounded-lg transition-all duration-500 flex items-center justify-end pr-3" style={{ width: `${barW}%` }}>
                                      <span className="text-xs font-mono font-bold text-primary-foreground whitespace-nowrap">{formatCurrency(tc.value)}</span>
                                    </div>
                                  </div>
                                  <span className="text-sm font-mono text-muted-foreground w-14 text-right">{pct}%</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : <p className="text-sm text-muted-foreground font-mono">Sem dados</p>;
                    })()}
                  </AnimatedCard>
                </div>

                {/* Tabela de Preços Concorrentes (Magento BI) */}
                <AnimatedCard delay={0.19} hover={false} className="rounded-xl border border-border bg-card p-6">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-5">
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setCompetitorsCollapsed(v => !v)}
                        aria-label={competitorsCollapsed ? "Expandir" : "Recolher"}
                      >
                        {competitorsCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                      </Button>
                      <div>
                        <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                          <Tag className="w-4 h-4 text-primary" />Monitor de Preços Concorrentes
                        </h3>
                        <p className="text-[10px] font-mono text-muted-foreground uppercase mt-1">Comparação direta com o mercado</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative w-full sm:w-56">
                        <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          value={competitorsSearch}
                          onChange={(e) => setCompetitorsSearch(e.target.value)}
                          placeholder="SKU ou título…"
                          className="pl-8 h-9"
                        />
                      </div>
                      <Select value={competitorsPageSize} onValueChange={setCompetitorsPageSize}>
                        <SelectTrigger className="w-[110px] h-9"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="10">10 produtos</SelectItem>
                          <SelectItem value="50">50 produtos</SelectItem>
                          <SelectItem value="100">100 produtos</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 gap-2 font-mono text-[10px] uppercase border-primary/20 hover:bg-primary/5"
                        onClick={() => {
                          setEditingCompetitor({
                            sku: "",
                            product_name: "",
                            our_price: 0,
                            competitor_price: 0,
                            competitor_url: ""
                          });
                          setIsEditDialogOpen(true);
                        }}
                      >
                        <Plus className="w-3.5 h-3.5" /> Adicionar
                      </Button>
                    </div>
                  </div>
                  {!competitorsCollapsed && (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent border-border">
                          <TableHead className="text-[10px] font-mono uppercase">Produto</TableHead>
                          <TableHead className="text-[10px] font-mono uppercase text-right">Nosso</TableHead>
                          <TableHead className="text-[10px] font-mono uppercase text-right">Concorrente</TableHead>
                          <TableHead className="text-[10px] font-mono uppercase text-right">Diferença</TableHead>
                          <TableHead className="text-[10px] font-mono uppercase text-right">Link</TableHead>
                          <TableHead className="text-[10px] font-mono uppercase text-right">Ações</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(() => {
                          const term = competitorsSearch.trim().toLowerCase();
                          const filtered = competitors.filter(c => {
                            if (!term) return true;
                            return String(c.sku || "").toLowerCase().includes(term) ||
                                   String(c.product_name || "").toLowerCase().includes(term);
                          }).slice(0, Number(competitorsPageSize) || 10);
                          if (filtered.length === 0) {
                            return <TableRow><TableCell colSpan={6} className="text-center py-10 text-muted-foreground italic font-mono text-xs">Nenhum concorrente monitorado.</TableCell></TableRow>;
                          }
                          return filtered.map(c => {
                            const diff = c.competitor_price > 0 ? ((c.our_price - c.competitor_price) / c.competitor_price) * 100 : 0;
                            return (
                              <TableRow key={c.id} className="border-border hover:bg-secondary/20">
                                <TableCell className="font-mono text-xs font-bold">{c.product_name || c.sku}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{formatCurrency(c.our_price)}</TableCell>
                                <TableCell className="text-right font-mono text-xs">{formatCurrency(c.competitor_price)}</TableCell>
                                <TableCell className={cn("text-right font-mono text-xs font-bold", diff > 0 ? "text-rose-500" : "text-emerald-500")}>
                                  {diff > 0 ? `+${diff.toFixed(1)}%` : `${diff.toFixed(1)}%`}
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" title="Ver no Concorrente" onClick={() => openExternalProductUrl(c.competitor_url)} disabled={!c.competitor_url}>
                                    <Eye className="w-3.5 h-3.5" />
                                  </Button>
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="flex justify-end gap-1">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 w-7 p-0 text-muted-foreground hover:text-primary"
                                      onClick={() => {
                                        setEditingCompetitor(c);
                                        setIsEditDialogOpen(true);
                                      }}
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                                      onClick={() => handleDeleteCompetitor(c.id)}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            );
                          });
                        })()}
                      </TableBody>
                    </Table>
                  </div>
                  )}
                </AnimatedCard>

                {/* Empresa + Forma de Pagamento */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <AnimatedCard delay={0.17} hover={false} className="rounded-xl border border-border bg-card p-6">
                    <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-primary" />Por Empresa
                    </h3>
                    <ResponsiveContainer width="100%" height={Math.max(byEmpresa.length * 36, 120)}>
                      <BarChart data={byEmpresa} layout="vertical">
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" width={80} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
                        <Bar dataKey="value" fill="hsl(var(--primary))" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </AnimatedCard>

                  <AnimatedCard delay={0.18} hover={false} className="rounded-xl border border-border bg-card p-6">
                    <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                      <DollarSign className="w-4 h-4 text-primary" />Forma de Pagamento
                    </h3>
                    {byFormaPagto.length > 0 ? (
                      <div className="space-y-2">
                        {(() => {
                          const totalPagto = byFormaPagto.reduce((s, p) => s + p.value, 0);
                          return byFormaPagto.map((p, i) => {
                            const pct = totalPagto > 0 ? ((p.value / totalPagto) * 100).toFixed(1) : "0";
                            return (
                              <div key={p.name} className="flex items-center gap-3 py-2 px-3 rounded-lg bg-secondary/50 border border-border/50">
                                <span className="w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                                <span className="text-xs font-mono text-foreground flex-1 truncate">{p.name}</span>
                                <span className="text-xs font-mono text-muted-foreground">{pct}%</span>
                                <span className="text-xs font-mono font-bold text-primary">{formatCurrency(p.value)}</span>
                              </div>
                            );
                          });
                        })()}
                        <div className="flex items-center justify-between pt-2 mt-2 border-t border-border px-3">
                          <span className="text-xs font-mono font-bold text-foreground">Total</span>
                          <span className="text-sm font-mono font-bold text-primary">{formatCurrency(byFormaPagto.reduce((s, p) => s + p.value, 0))}</span>
                        </div>
                      </div>
                    ) : <p className="text-xs text-muted-foreground font-mono">Sem dados</p>}
                  </AnimatedCard>
                </div>

                {(filteredRankingGoals.length > 0 || rankingGoals.length > 0) && (
                  <AnimatedCard delay={0.2} hover={false} className="rounded-xl border border-border bg-card p-6">
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                      <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                        <Target className="w-5 h-5 text-primary" /> Ranking de Metas — {rankingPeriodLabel}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={rankingMonth}
                          onChange={(e) => setRankingMonth(Number(e.target.value))}
                          className="h-9 px-3 bg-secondary border border-border rounded-md text-sm font-mono text-foreground focus:ring-1 focus:ring-primary"
                          aria-label="Mês do ranking"
                        >
                          {MONTHS.map((m, i) => <option key={i} value={i}>{m}</option>)}
                        </select>
                        <select
                          value={rankingYear}
                          onChange={(e) => setRankingYear(Number(e.target.value))}
                          className="h-9 px-3 bg-secondary border border-border rounded-md text-sm font-mono text-foreground focus:ring-1 focus:ring-primary"
                          aria-label="Ano do ranking"
                        >
                          {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                        <input
                          type="text"
                          placeholder="Nicho de vendas (ex: móveis, cosméticos...)"
                          value={coachNicho}
                          onChange={e => setCoachNicho(e.target.value)}
                          className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm font-mono w-64 placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                        <Button onClick={handleCoachAnalysis} disabled={coachLoading} size="default" className="gap-2 font-mono text-sm">
                          {coachLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Brain className="w-5 h-5" />}
                          {coachLoading ? "Analisando..." : "Coach IA de Vendas"}
                        </Button>
                        <Button onClick={handleCeoAnalysis} disabled={ceoLoading} size="default" variant="outline" className="gap-2 font-mono text-sm border-destructive/50 text-destructive hover:bg-destructive/10">
                          {ceoLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <AlertTriangle className="w-5 h-5" />}
                          {ceoLoading ? "Analisando..." : "📊 Análise CEO"}
                        </Button>
                      </div>
                    </div>

                    {/* Unified Ranking Cards (grouped by seller) */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-2 gap-6 mb-5">
                      {(() => {
                        const groupedRank = rankingByChannel.reduce((acc, row) => {
                          if (!acc[row.vendedor]) acc[row.vendedor] = [];
                          acc[row.vendedor].push(row);
                          return acc;
                        }, {} as Record<string, typeof rankingByChannel>);

                        return Object.entries(groupedRank).map(([sellerName, channels], index) => {
                          const totalMeta = channels.reduce((s, c) => s + c.meta, 0);
                          const totalRealizado = channels.reduce((s, c) => s + c.realizado, 0);
                          const totalPct = totalMeta > 0 ? Math.round((totalRealizado / totalMeta) * 100) : 0;
                          const totalProjected = channels.reduce((s, c) => s + c.projected, 0);
                          
                          // Best tier among channels for the overall card look
                          const bestRow = channels.reduce((best, curr) => 
                            (curr.displayTier?.index ?? -1) > (best.displayTier?.index ?? -1) ? curr : best
                          , channels[0]);

                          const tierIdx = bestRow.displayTier?.index ?? -1;
                          const tierEmoji = tierIdx >= 3 ? "🚀" : tierIdx >= 2 ? "🏆" : tierIdx >= 1 ? "⚡" : tierIdx >= 0 ? "🔥" : "🏃";
                          const topBarColor = tierIdx >= 2 ? "hsl(var(--accent))" : tierIdx >= 1 ? "hsl(var(--primary))" : tierIdx >= 0 ? "hsl(var(--foreground))" : "hsl(var(--destructive))";

                          return (
                            <div key={sellerName} className="group rounded-xl border border-border bg-card hover:border-foreground/15 hover:shadow-lg p-7 flex flex-col gap-6 relative overflow-hidden transition-all duration-300">
                              <div className="absolute top-0 left-0 right-0 h-[3px]" style={{ background: topBarColor, opacity: 0.8 }} />
                              
                              <div className="flex items-center justify-between pt-2">
                                <div className="flex items-center gap-4">
                                  <span className="text-5xl drop-shadow-sm">{tierEmoji}</span>
                                  <div>
                                    <h4 className="font-mono font-bold text-foreground text-xl leading-tight">{sellerName}</h4>
                                    <p className="text-xs font-mono text-muted-foreground mt-1 uppercase tracking-wider">
                                      {channels.length} {channels.length === 1 ? "Canal de Venda" : "Canais de Venda"}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex flex-col items-end gap-2">
                                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary/10 to-accent/10 flex items-center justify-center border border-primary/10">
                                    <span className="text-sm font-mono font-bold text-primary">{index + 1}º</span>
                                  </div>
                                  <span className={cn("inline-flex items-center px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-widest", 
                                    channels.some(c => c.willHit) ? "bg-accent/15 text-accent" : "bg-destructive/15 text-destructive"
                                  )}>
                                    {channels.some(c => c.willHit) ? "✅ No Caminho" : "⚠️ Em Risco"}
                                  </span>
                                </div>
                              </div>

                              {/* Overall Stats */}
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div className="bg-secondary/30 rounded-xl p-4 border border-border/40">
                                  <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Meta Total</p>
                                  <p className="text-2xl font-mono font-bold text-foreground">{formatCurrency(totalMeta)}</p>
                                </div>
                                <div className="bg-secondary/30 rounded-xl p-4 border border-border/40">
                                  <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Realizado Total</p>
                                  <p className="text-2xl font-mono font-bold text-foreground">{formatCurrency(totalRealizado)}</p>
                                </div>
                                <div className="bg-primary/5 rounded-xl p-4 border border-primary/20 flex flex-col items-center justify-center">
                                  <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Atingimento</p>
                                  <p className="text-4xl font-mono font-black text-primary">{totalPct}%</p>
                                </div>
                              </div>

                              {/* Individual Channels Detail with progress bars */}
                              <div className="space-y-6 pt-4 border-t border-border/40">
                                <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground font-bold">Detalhamento por Canal</p>
                                <div className="grid grid-cols-1 gap-5">
                                  {channels.map((ch, idx) => {
                                    const chTierIdx = ch.displayTier?.index ?? -1;
                                    const chColor = chTierIdx >= 2 ? "hsl(var(--accent))" : chTierIdx >= 1 ? "hsl(var(--primary))" : chTierIdx >= 0 ? "hsl(var(--foreground))" : "hsl(var(--destructive))";
                                    
                                    return (
                                      <div key={idx} className="space-y-3">
                                        <div className="flex items-center justify-between">
                                          <div className="flex items-center gap-2">
                                            <span className="text-base font-mono font-bold text-foreground">{ch.canal}</span>
                                            <span className={cn("text-[9px] px-2 py-0.5 rounded-full font-mono font-bold uppercase", 
                                              chTierIdx >= 2 ? "bg-accent/15 text-accent" : chTierIdx >= 1 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                                            )}>
                                              {ch.displayTier?.name || "Abaixo do Start"}
                                            </span>
                                          </div>
                                          <span className="text-lg font-mono font-bold text-foreground">{ch.pct}%</span>
                                        </div>
                                        
                                        {/* Status bars like before */}
                                        <div className="relative h-2 w-full bg-muted rounded-full overflow-hidden">
                                          <div className="absolute h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(ch.pct, 100)}%`, backgroundColor: chColor }} />
                                        </div>

                                        <div className="grid grid-cols-2 gap-4 text-xs font-mono text-muted-foreground">
                                          <div className="flex flex-col gap-1">
                                            <span>Realizado: <span className="text-foreground font-bold text-sm">{formatCurrency(ch.realizado)}</span></span>
                                            <span>Meta: <span className="text-foreground text-sm">{formatCurrency(ch.meta)}</span></span>
                                          </div>
                                          <div className="flex flex-col items-end gap-1">
                                            <span>Falta: <span className={cn("font-bold text-sm", ch.falta > 0 ? "text-destructive" : "text-emerald-500")}>{formatCurrency(ch.falta)}</span></span>
                                            <span>Projeção: <span className="text-foreground text-sm">{formatCurrency(ch.projected)}</span></span>
                                          </div>
                                          </div>
                                          {ch.weekMeta > 0 && (
                                            <div className="flex flex-col gap-1 mt-2 border-t border-border/20 pt-2">
                                              <span className="text-[10px] text-primary/70 uppercase">Meta Semanal</span>
                                              <div className="flex justify-between items-center">
                                                <span>Realizado Sem.: <span className="text-foreground font-bold">{formatCurrency(ch.weekReal)}</span></span>
                                                <span className="text-primary font-bold">{ch.weekPct}%</span>
                                              </div>
                                              <div className="flex justify-between items-center">
                                                <span>Meta Sem.: <span className="text-foreground">{formatCurrency(ch.weekMeta)}</span></span>
                                                <span>Falta: <span className={cn("font-bold", (ch.weekMeta - ch.weekReal) > 0 ? "text-destructive" : "text-emerald-500")}>
                                                  {formatCurrency(Math.max(0, ch.weekMeta - ch.weekReal))}
                                                </span></span>
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="pt-2 mt-auto border-t border-border/30 flex justify-between items-center font-mono">
                                <span className="text-[11px] text-muted-foreground uppercase tracking-wider">📈 Projeção Consolidada</span>
                                <span className="text-foreground font-bold text-2xl">{formatCurrency(totalProjected)}</span>
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>

                    {/* Tabela unificada de pagamento por canal */}
                    <div className="rounded-xl border border-border bg-card overflow-hidden">
                      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                        <h4 className="text-sm font-mono uppercase tracking-widest text-muted-foreground">Tabela Unificada — Valores a Pagar (por canal)</h4>
                        <span className="text-xs font-mono text-muted-foreground">{unifiedPayoutRows.length} linhas</span>
                      </div>

                      {unifiedPayoutRows.length === 0 ? (
                        <p className="text-sm text-muted-foreground font-mono p-4">Sem metas por canal para este período.</p>
                      ) : (
                        <div>
                          <table className="w-full table-fixed">
                            <thead className="bg-secondary/50 border-b border-border">
                              <tr className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground text-left">
                                <th className="px-2 py-2.5 w-[18%]">Vendedor</th>
                                <th className="px-2 py-2.5 w-[12%]">Canal</th>
                                <th className="px-2 py-2.5 w-[22%]">Atingimento</th>
                                <th className="px-2 py-2.5 w-[8%]">Faixa</th>
                                <th className="px-2 py-2.5 w-[7%]">Taxa</th>
                                <th className="px-2 py-2.5 w-[12%]">Comissão</th>
                                <th className="px-2 py-2.5 w-[12%]">Bônus Sem.</th>
                                <th className="px-2 py-2.5 w-[9%] text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {unifiedPayoutRows.map((row) => (
                                <tr key={`payout-${row.key}`} className="border-b border-border/50 hover:bg-secondary/30">
                                  <td className="px-2 py-2.5 text-xs font-mono text-foreground font-bold truncate">{row.vendedor}</td>
                                  <td className="px-2 py-2.5 text-xs font-mono text-muted-foreground truncate">{row.canal}</td>
                                  <td className="px-2 py-2.5 text-xs font-mono text-foreground">
                                    <span className="font-bold">{row.pct}%</span>
                                    <span className="text-muted-foreground text-[10px] block">{formatCurrency(row.realizado)} / {formatCurrency(row.meta)}</span>
                                  </td>
                                  <td className="px-2 py-2.5 text-xs font-mono text-foreground">{row.currentTier?.name || "—"}</td>
                                  <td className="px-2 py-2.5 text-xs font-mono text-foreground">{row.currentTier ? `${row.commPct.toFixed(2)}%` : "—"}</td>
                                  <td className="px-2 py-2.5 text-xs font-mono text-foreground">{row.currentTier ? formatCurrency(row.comissaoValor) : "—"}</td>
                                  <td className="px-2 py-2.5 text-xs font-mono text-foreground">
                                    <span>{row.totalBonusSemanal > 0 ? formatCurrency(row.totalBonusSemanal) : "—"}</span>
                                    {row.totalBonusSemanal > 0 && <span className="text-muted-foreground text-[10px] block">{row.semanasAtingidas}x de {formatCurrency(row.bonusSemanal)}</span>}
                                  </td>
                                  <td className="px-2 py-2.5 text-xs font-mono font-bold text-accent text-right">{row.currentTier ? formatCurrency(row.valorTotalPagar) : "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Coach AI Analysis */}
                    {coachAnalysis && (
                      <div className="mt-6 pt-6 border-t border-border">
                        <h4 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                          <Brain className="w-4 h-4 text-accent" /> Análise do Coach de Vendas
                        </h4>
                        <div className="prose prose-sm prose-invert max-w-none font-mono text-sm text-foreground leading-relaxed [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-primary [&_h2]:mt-6 [&_h2]:mb-3 [&_h2]:border-b [&_h2]:border-border [&_h2]:pb-2 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-accent [&_h3]:mt-4 [&_h3]:mb-2 [&_ul]:space-y-1.5 [&_li]:text-muted-foreground [&_strong]:text-foreground [&_p]:text-muted-foreground [&_p]:mb-3 [&_table]:hidden">
                          <ReactMarkdown>{coachAnalysis}</ReactMarkdown>
                        </div>
                      </div>
                    )}

                    {/* CEO Team Analysis */}
                    {ceoAnalysis && (
                      <div className="mt-6 pt-6 border-t-2 border-destructive/30">
                        <h4 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-destructive" /> 📊 Análise Estratégica CEO — Avaliação da Equipe
                        </h4>
                        <div className="prose prose-sm prose-invert max-w-none font-mono text-sm text-foreground leading-relaxed [&>hr]:my-8 [&>hr]:border-destructive/20 [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-primary [&_h2]:mt-6 [&_h2]:mb-3 [&_h2]:border-b [&_h2]:border-border [&_h2]:pb-2 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-accent [&_h3]:mt-4 [&_h3]:mb-2 [&_ul]:space-y-1.5 [&_li]:text-muted-foreground [&_strong]:text-foreground [&_p]:text-muted-foreground [&_p]:mb-3 [&_table]:hidden">
                          <ReactMarkdown>{ceoAnalysis}</ReactMarkdown>
                        </div>
                      </div>
                    )}
                  </AnimatedCard>
                )}

                {/* Geographic Analysis */}
                <SalesGeographyPanel vendasFiltered={vendasFiltered as any} prevVendasFiltered={prevVendasFiltered as any} />

                {/* ICMS Destino por Estado */}
                {(() => {
                  const icmsData = vendasFiltered.reduce((acc, d) => {
                    const icms = d.icms_uf_destino || 0;
                    if (icms === 0) return acc;
                    const uf = d.estado || "N/A";
                    if (!acc[uf]) acc[uf] = 0;
                    acc[uf] += icms;
                    return acc;
                  }, {} as Record<string, number>);
                  const icmsSorted = Object.entries(icmsData).sort((a, b) => b[1] - a[1]);
                  const icmsTotal = icmsSorted.reduce((s, [, v]) => s + v, 0);
                  if (icmsTotal === 0) return null;
                  return (
                    <AnimatedCard delay={0.27} hover={false} className="rounded-xl border border-border bg-card p-6">
                      <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2 mb-4">
                        <DollarSign className="w-5 h-5 text-primary" /> ICMS UF Destino
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                        <div className="p-3 rounded-lg border border-primary/20 bg-primary/5">
                          <p className="text-[10px] font-mono text-muted-foreground uppercase">Total ICMS</p>
                          <p className="text-lg font-mono font-bold text-primary">{formatCurrency(icmsTotal)}</p>
                        </div>
                        <div className="p-3 rounded-lg border border-border bg-secondary/30">
                          <p className="text-[10px] font-mono text-muted-foreground uppercase">Estados</p>
                          <p className="text-lg font-mono font-bold text-foreground">{icmsSorted.length}</p>
                        </div>
                        <div className="p-3 rounded-lg border border-border bg-secondary/30">
                          <p className="text-[10px] font-mono text-muted-foreground uppercase">Média/Estado</p>
                          <p className="text-lg font-mono font-bold text-foreground">{formatCurrency(icmsSorted.length > 0 ? icmsTotal / icmsSorted.length : 0)}</p>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-border">
                              <th className="text-left py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">Estado</th>
                              <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">ICMS Destino</th>
                              <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">%</th>
                              <th className="text-left py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground w-32">Proporção</th>
                            </tr>
                          </thead>
                          <tbody>
                            {icmsSorted.map(([uf, value]) => {
                              const pct = icmsTotal > 0 ? (value / icmsTotal) * 100 : 0;
                              return (
                                <tr key={uf} className="border-b border-border/50 hover:bg-secondary/30">
                                  <td className="py-2 px-2 text-xs font-mono font-medium text-foreground">{uf}</td>
                                  <td className="py-2 px-2 text-xs font-mono text-primary font-bold text-right">{formatCurrency(value)}</td>
                                  <td className="py-2 px-2 text-xs font-mono text-muted-foreground text-right">{pct.toFixed(1)}%</td>
                                  <td className="py-2 px-2">
                                    <div className="h-2 rounded-full bg-secondary overflow-hidden">
                                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                            <tr className="border-t-2 border-border">
                              <td className="py-2 px-2 text-xs font-mono font-bold">Total</td>
                              <td className="py-2 px-2 text-xs font-mono font-bold text-primary text-right">{formatCurrency(icmsTotal)}</td>
                              <td className="py-2 px-2 text-xs font-mono font-bold text-right">100%</td>
                              <td></td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </AnimatedCard>
                  );
                })()}


                <AnimatedCard delay={0.28} hover={false} className="rounded-xl border border-border bg-card p-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                    <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-accent" />Análise IA do Período
                    </h3>
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="text-xs font-mono text-muted-foreground uppercase block mb-1">Comparar com</label>
                        <div className="flex flex-wrap items-center gap-2">
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="outline" className={cn("w-[160px] justify-start text-left font-mono text-sm h-10")}>
                                <CalendarIcon className="mr-2 h-4 w-4" />{format(compareFrom, "dd/MM/yyyy")}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                              <Calendar
                                mode="single"
                                selected={compareFrom}
                                onSelect={(d) => {
                                  if (!d) return;
                                  setCompareFrom(d);
                                  setCompareYear(d.getFullYear());
                                }}
                                initialFocus
                                className="p-3 pointer-events-auto"
                              />
                            </PopoverContent>
                          </Popover>
                          <span className="text-xs font-mono text-muted-foreground">até</span>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="outline" className={cn("w-[160px] justify-start text-left font-mono text-sm h-10")}>
                                <CalendarIcon className="mr-2 h-4 w-4" />{format(compareTo, "dd/MM/yyyy")}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                              <Calendar
                                mode="single"
                                selected={compareTo}
                                onSelect={(d) => {
                                  if (!d) return;
                                  setCompareTo(d);
                                  setCompareYear(d.getFullYear());
                                }}
                                initialFocus
                                className="p-3 pointer-events-auto"
                              />
                            </PopoverContent>
                          </Popover>
                          <select
                            value={compareYear}
                            onChange={e => handleCompareYearChange(Number(e.target.value))}
                            className="px-3 py-2 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground"
                          >
                            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                          </select>
                        </div>
                      </div>
                      <Button onClick={handleAiAnalysis} disabled={aiLoading} size="default" className="gap-2 font-mono text-sm">
                        {aiLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                        {aiLoading ? "Analisando..." : "Gerar Análise"}
                      </Button>
                    </div>
                  </div>
                  {aiAnalysis ? (
                    <div className="prose prose-sm prose-invert max-w-none font-mono text-sm text-foreground leading-relaxed [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-primary [&_h2]:mt-6 [&_h2]:mb-3 [&_h2]:border-b [&_h2]:border-border [&_h2]:pb-2 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-accent [&_h3]:mt-4 [&_h3]:mb-2 [&_ul]:space-y-1.5 [&_li]:text-muted-foreground [&_strong]:text-foreground [&_p]:text-muted-foreground [&_p]:mb-3 [&_table]:hidden">
                      <ReactMarkdown>{aiAnalysis}</ReactMarkdown>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground font-mono text-center py-8">
                      Selecione o período de comparação e clique para gerar uma análise inteligente.
                    </p>
                  )}
                </AnimatedCard>
                {/* Magento BI Unificado */}
                <div className="pt-8 border-t border-border/50">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                      <TrendingUpIcon className="w-6 h-6 text-primary" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold tracking-tight">Magento Advanced BI</h2>
                      <p className="text-muted-foreground text-sm">Estratégia, inventário e auditoria comercial.</p>
                    </div>
                  </div>

                  <Tabs defaultValue="vitals" className="space-y-6">
                    <TabsList className="bg-muted/50 p-1 rounded-xl flex flex-wrap h-auto">
                      <TabsTrigger value="vitals" className="rounded-lg">Saúde Geral</TabsTrigger>
                      <TabsTrigger value="clientes" className="rounded-lg">Matriz RFM</TabsTrigger>
                      <TabsTrigger value="estoque" className="rounded-lg">Estoque Preditivo Inteligente</TabsTrigger>
                      <TabsTrigger value="checkout" className="rounded-lg">Checkout & Cupons</TabsTrigger>
                      <TabsTrigger value="concorrentes" className="rounded-lg">Monitor de Preços</TabsTrigger>
                    </TabsList>

                    <TabsContent value="vitals" className="space-y-6 animate-in fade-in duration-500">
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                        <Card className="bg-card/50 border-border/50 backdrop-blur-sm shadow-sm">
                          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                            <CardTitle className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Faturamento Bruto</CardTitle>
                            <DollarSign className="h-4 w-4 text-primary" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold font-mono">{formatCurrency(magentoVitals.gross)}</div>
                            <p className="text-[10px] text-muted-foreground mt-1 font-mono uppercase">Total via Magento</p>
                          </CardContent>
                        </Card>
                        <Card className="bg-card/50 border-border/50 backdrop-blur-sm shadow-sm">
                          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                            <CardTitle className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Faturamento Líquido</CardTitle>
                            <TrendingUpIcon className="h-4 w-4 text-accent" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold font-mono text-accent">{formatCurrency(magentoVitals.net)}</div>
                            <p className="text-[10px] text-muted-foreground mt-1 font-mono uppercase">Pós descontos de cupons</p>
                          </CardContent>
                        </Card>
                        <Card className="bg-card/50 border-border/50 backdrop-blur-sm shadow-sm">
                          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                            <CardTitle className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Ticket Médio</CardTitle>
                            <ShoppingCart className="h-4 w-4 text-primary" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold font-mono">{formatCurrency(magentoVitals.ticket)}</div>
                            <p className="text-[10px] text-muted-foreground mt-1 font-mono uppercase">Média por pedido BI</p>
                          </CardContent>
                        </Card>
                        <Card className="bg-card/50 border-border/50 backdrop-blur-sm shadow-sm">
                          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                            <CardTitle className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Taxa Conversão</CardTitle>
                            <Activity className="h-4 w-4 text-primary" />
                          </CardHeader>
                          <CardContent>
                            <div className="text-2xl font-bold font-mono text-primary">{magentoVitals.conversion}%</div>
                            <p className="text-[10px] text-muted-foreground mt-1 font-mono uppercase">Visitas vs Compras</p>
                          </CardContent>
                        </Card>
                      </div>

                      <Card className="bg-card/50 border-border/50 shadow-sm overflow-hidden">
                        <CardHeader>
                          <CardTitle className="text-sm font-mono uppercase tracking-widest text-muted-foreground">Evolução Diária (Magento)</CardTitle>
                        </CardHeader>
                        <CardContent className="h-[300px]">
                          {loadingBI ? (
                            <div className="h-full flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={magentoChartData}>
                                <defs>
                                  <linearGradient id="colorMagento" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                                    <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0}/>
                                  </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--muted-foreground)/0.2)" />
                                <XAxis dataKey="name" fontSize={11} tickLine={false} axisLine={false} />
                                <YAxis fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `R$${v}`} />
                                <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--background))', borderColor: 'hsl(var(--border))', fontSize: 12 }} />
                                <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fillOpacity={1} fill="url(#colorMagento)" strokeWidth={2} />
                              </AreaChart>
                            </ResponsiveContainer>
                          )}
                        </CardContent>
                      </Card>
                    </TabsContent>

                    <TabsContent value="clientes" className="space-y-6 animate-in fade-in duration-500">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {Object.entries(rfmGroups).map(([group, members]) => (
                          <Card key={group} className="bg-card/50 border-border/50">
                            <CardHeader className="pb-2">
                              <CardTitle className="text-sm font-mono uppercase text-muted-foreground flex justify-between items-center">
                                {group} <Users className="w-4 h-4" />
                              </CardTitle>
                            </CardHeader>
                            <CardContent>
                              <div className="text-3xl font-bold font-mono text-primary mb-1">{members.length}</div>
                              <p className="text-[10px] text-muted-foreground font-mono uppercase mb-4">Clientes Identificados</p>
                              <Button variant="outline" size="sm" className="w-full text-[10px] font-mono h-7 uppercase" disabled={members.length === 0}>Exportar Lista</Button>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    </TabsContent>

                    <TabsContent value="estoque" className="space-y-6 animate-in fade-in duration-500">
                      <Card className="bg-card/50 border-border/50">
                        <CardHeader className="flex flex-row items-center justify-between">
                          <div>
                            <CardTitle className="text-sm font-mono uppercase text-muted-foreground">Previsão de Ruptura</CardTitle>
                            <CardDescription className="text-xs">Produtos com risco de zerar estoque baseado no giro ({filteredInventory.length} encontrados)</CardDescription>
                          </div>
                          <AlertTriangle className="w-5 h-5 text-amber-500" />
                        </CardHeader>
                        <CardContent>
                          <div className="flex flex-col md:flex-row gap-4 mb-6">
                            <div className="relative flex-1">
                              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                              <Input
                                placeholder="Pesquisar por SKU ou descrição..."
                                className="pl-10 bg-secondary/30 border-border font-mono text-xs uppercase"
                                value={inventorySearch}
                                onChange={(e) => {
                                  setInventorySearch(e.target.value);
                                  setInventoryLimit(50); // Reset limit on search
                                }}
                              />
                            </div>
                            <Select value={inventoryFilter} onValueChange={(v) => {
                              setInventoryFilter(v);
                              setInventoryLimit(50); // Reset limit on filter change
                            }}>
                              <SelectTrigger className="w-full md:w-[200px] bg-secondary/30 border-border font-mono text-xs uppercase">
                                <SelectValue placeholder="Filtrar por..." />
                              </SelectTrigger>
                              <SelectContent>
                                 <SelectItem value="all">Todos os Produtos</SelectItem>
                                 <SelectItem value="top_sales">Mais Vendidos</SelectItem>
                                 <SelectItem value="out_of_stock">Sem Estoque</SelectItem>
                                 <SelectItem value="critical">Risco Crítico (&lt; 7 dias)</SelectItem>
                                 <SelectItem value="attention">Atenção (&lt; 30 dias)</SelectItem>
                                 <SelectItem value="high_velocity">Giro Alto</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="overflow-x-auto">
                            <Table>
                              <TableHeader>
                                <TableRow className="hover:bg-transparent">
                                  <TableHead className="text-[10px] font-mono uppercase h-10">Produto / SKU</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Qtd</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Giro</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Duração</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Status</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {filteredInventory.length === 0 ? (
                                  <TableRow><TableCell colSpan={5} className="text-center py-8 text-xs font-mono text-muted-foreground italic">Nenhum produto encontrado</TableCell></TableRow>
                                ) : (
                                  filteredInventory.slice(0, inventoryLimit).map(i => (
                                    <TableRow key={i.sku} className="hover:bg-secondary/20">
                                      <TableCell className="py-3">
                                        <div className="flex flex-col">
                                          <span className="font-mono text-xs font-bold">{i.sku}</span>
                                          {i.product_name && <span className="text-[10px] text-muted-foreground truncate max-w-[200px]">{i.product_name}</span>}
                                        </div>
                                      </TableCell>
                                      <TableCell className="text-right font-mono text-xs py-3">{i.qty}</TableCell>
                                      <TableCell className="text-right font-mono text-xs py-3">{i.velocity}</TableCell>
                                      <TableCell className="text-right font-mono text-xs py-3">
                                        {i.daysLeft > 365 ? "+1 ano" : `${Math.round(i.daysLeft)} dias`}
                                      </TableCell>
                                      <TableCell className="text-right py-3">
                                        <Badge variant={i.daysLeft < 7 ? "destructive" : "secondary"} className={cn("text-[9px] font-mono uppercase", i.daysLeft < 30 && i.daysLeft >= 7 && "bg-amber-500/10 text-amber-500 border-amber-500/20")}>
                                          {i.qty <= 0 ? "Esgotado" : i.daysLeft < 7 ? "Crítico" : i.daysLeft < 30 ? "Atenção" : "Saudável"}
                                        </Badge>
                                      </TableCell>
                                    </TableRow>
                                  ))
                                )}
                              </TableBody>
                            </Table>
                          </div>
                          
                          {filteredInventory.length > inventoryLimit && (
                            <div className="flex justify-center mt-6">
                              <Button 
                                variant="outline" 
                                size="sm" 
                                className="font-mono text-[10px] uppercase gap-2"
                                onClick={() => setInventoryLimit(prev => prev + 50)}
                              >
                                <Plus className="w-3 h-3" /> Carregar mais produtos ({filteredInventory.length - inventoryLimit} restantes)
                              </Button>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    </TabsContent>

                    <TabsContent value="checkout" className="space-y-6 animate-in fade-in duration-500">
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <Card className="bg-card/50 border-border/50">
                          <CardHeader>
                            <CardTitle className="text-sm font-mono uppercase text-muted-foreground">Carrinhos Abandonados</CardTitle>
                            <CardDescription className="text-xs text-muted-foreground">Últimas tentativas sem conclusão</CardDescription>
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-3">
                              {abandonedCarts.slice(0, 5).map(c => (
                                <div key={c.quote_id} className="flex items-center justify-between p-3 rounded-lg border border-border/50 bg-secondary/20">
                                  <div className="min-w-0">
                                    <p className="text-xs font-mono font-bold truncate text-foreground">{c.customer_email || "Visitante Anon."}</p>
                                    <p className="text-[10px] font-mono text-muted-foreground">Valor: {formatCurrency(Number(c.total_value))}</p>
                                  </div>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 text-primary"><ArrowRight className="w-4 h-4" /></Button>
                                </div>
                              ))}
                              {abandonedCarts.length === 0 && <p className="text-center py-8 text-xs font-mono text-muted-foreground italic">Nenhum abandono registrado</p>}
                            </div>
                          </CardContent>
                        </Card>

                        <Card className="bg-card/50 border-border/50">
                          <CardHeader>
                            <CardTitle className="text-sm font-mono uppercase text-muted-foreground">Performance de Cupons</CardTitle>
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-3">
                              {coupons.slice(0, 5).map(c => (
                                <div key={c.code} className="flex items-center justify-between p-3 rounded-lg border border-border/50 bg-secondary/20">
                                  <div>
                                    <Badge variant="outline" className="font-mono text-[10px] uppercase border-primary/30 text-primary">{c.code}</Badge>
                                    <p className="text-[10px] font-mono text-muted-foreground mt-1">Usos: {c.count}</p>
                                  </div>
                                  <div className="text-right">
                                    <p className="text-xs font-mono font-bold text-rose-500">{formatCurrency(c.discount)}</p>
                                    <p className="text-[10px] font-mono text-muted-foreground italic">Economia Gerada</p>
                                  </div>
                                </div>
                              ))}
                              {coupons.length === 0 && <p className="text-center py-8 text-xs font-mono text-muted-foreground italic">Nenhum cupom utilizado</p>}
                            </div>
                          </CardContent>
                        </Card>
                      </div>
                    </TabsContent>
                    
                    <TabsContent value="concorrentes" className="space-y-6 animate-in fade-in duration-500">
                      <Card className="bg-card/50 border-border/50">
                        <CardHeader className="flex flex-row items-center justify-between">
                          <div>
                            <CardTitle className="text-sm font-mono uppercase text-muted-foreground">Monitoramento de Preços</CardTitle>
                            <CardDescription className="text-xs text-muted-foreground">Comparação estratégica com concorrentes</CardDescription>
                          </div>
                          <Button size="sm" className="gap-2 h-8 font-mono text-[10px] uppercase" onClick={() => {
                            setEditingCompetitor({
                              sku: "",
                              product_name: "",
                              our_price: 0,
                              competitor_price: 0,
                              competitor_url: ""
                            });
                            setIsEditDialogOpen(true);
                          }}>
                            <Edit2 className="w-3 h-3" /> Adicionar
                          </Button>
                        </CardHeader>
                        <CardContent>
                          <div className="overflow-x-auto">
                            <Table>
                              <TableHeader>
                                <TableRow className="hover:bg-transparent">
                                  <TableHead className="text-[10px] font-mono uppercase h-10">Produto</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Nosso</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Concorrente</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Diff</TableHead>
                                  <TableHead className="text-[10px] font-mono uppercase h-10 text-right">Ações</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {competitors.length === 0 ? (
                                  <TableRow><TableCell colSpan={5} className="text-center py-8 text-xs font-mono text-muted-foreground italic">Nenhum concorrente cadastrado</TableCell></TableRow>
                                ) : (
                                  competitors.map(c => {
                                    const diff = ((c.our_price - c.competitor_price) / c.competitor_price) * 100;
                                    return (
                                      <TableRow key={c.id} className="hover:bg-secondary/20">
                                        <TableCell className="py-3">
                                          <div className="flex items-center gap-3">
                                            {productImages[c.sku] ? (
                                              <img
                                                src={productImages[c.sku]}
                                                alt={c.sku}
                                                loading="lazy"
                                                className="w-12 h-12 rounded-md object-cover border border-border bg-muted flex-shrink-0"
                                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                                              />
                                            ) : (
                                              <div className="w-12 h-12 rounded-md border border-border bg-muted flex items-center justify-center flex-shrink-0">
                                                <Tag className="w-4 h-4 text-muted-foreground" />
                                              </div>
                                            )}
                                            <div className="flex flex-col min-w-0">
                                              <span className="font-mono text-xs font-bold">{c.sku}</span>
                                              {c.product_name && <span className="text-[10px] text-muted-foreground truncate max-w-[220px]">{c.product_name}</span>}
                                            </div>
                                          </div>
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs py-3">{formatCurrency(c.our_price)}</TableCell>
                                        <TableCell className="text-right font-mono text-xs py-3">{formatCurrency(c.competitor_price)}</TableCell>
                                        <TableCell className={cn("text-right font-mono text-xs py-3 font-bold", diff > 0 ? "text-rose-500" : "text-emerald-500")}>
                                          {diff > 0 ? `+${diff.toFixed(1)}%` : `${diff.toFixed(1)}%`}
                                        </TableCell>
                                        <TableCell className="text-right py-3">
                                          <div className="flex justify-end gap-1">
                                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openExternalProductUrl(c.competitor_url)} disabled={!c.competitor_url}>
                                              <Eye className="w-3.5 h-3.5" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-amber-500" onClick={() => {
                                              setEditingCompetitor(c);
                                              setIsEditDialogOpen(true);
                                            }}>
                                              <Edit2 className="w-3.5 h-3.5" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-500" onClick={() => handleDeleteCompetitor(c.id)}>
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </Button>
                                          </div>
                                        </TableCell>
                                      </TableRow>
                                    );
                                  })
                                )}
                              </TableBody>
                            </Table>
                          </div>
                        </CardContent>
                      </Card>
                    </TabsContent>
                  </Tabs>
                </div>
              </>
            )}
            </div>
          </div>
        </AnimatedPage>
      </div>
      
      {/* Dialog de Edição de Monitoramento de Preços */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="sm:max-w-[500px] bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-mono uppercase tracking-tight text-primary flex items-center gap-2">
              <Tag className="w-4 h-4" /> 
              {editingCompetitor?.id ? "Editar Monitoramento" : "Novo Monitoramento"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="sku" className="text-[10px] font-mono uppercase text-muted-foreground">SKU do Produto</Label>
              <Input id="sku" value={editingCompetitor?.sku || ""} onChange={e => setEditingCompetitor({...editingCompetitor, sku: e.target.value})} className="bg-secondary/30 border-border font-mono text-sm uppercase" placeholder="EX: SKU-123" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="name" className="text-[10px] font-mono uppercase text-muted-foreground">Nome / Descrição</Label>
              <Input id="name" value={editingCompetitor?.product_name || ""} onChange={e => setEditingCompetitor({...editingCompetitor, product_name: e.target.value})} className="bg-secondary/30 border-border font-mono text-sm" placeholder="Nome do produto" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="our_price" className="text-[10px] font-mono uppercase text-muted-foreground">Nosso Preço</Label>
                <Input id="our_price" type="number" value={editingCompetitor?.our_price || 0} onChange={e => setEditingCompetitor({...editingCompetitor, our_price: Number(e.target.value)})} className="bg-secondary/30 border-border font-mono text-sm" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="comp_price" className="text-[10px] font-mono uppercase text-muted-foreground">Preço Concorrente</Label>
                <Input id="comp_price" type="number" value={editingCompetitor?.competitor_price || 0} onChange={e => setEditingCompetitor({...editingCompetitor, competitor_price: Number(e.target.value)})} className="bg-secondary/30 border-border font-mono text-sm" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="url" className="text-[10px] font-mono uppercase text-muted-foreground">URL do Concorrente</Label>
              <Input id="url" value={editingCompetitor?.competitor_url || ""} onChange={e => setEditingCompetitor({...editingCompetitor, competitor_url: e.target.value})} className="bg-secondary/30 border-border font-mono text-sm" placeholder="https://concorrente.com/produto" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditDialogOpen(false)} className="font-mono text-xs uppercase h-9">Cancelar</Button>
            <Button onClick={handleSaveCompetitor} className="font-mono text-xs uppercase h-9 bg-primary hover:bg-primary/90">Salvar Monitoramento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default WarRoomPage;
