import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { usePendingNfs } from "@/hooks/usePendingNfs";
import { useCommissionRates } from "@/hooks/useCommissionRates";
import { findCommission, tierFor, returnsTotal } from "@/lib/payout";
import CancelamentosAuditDialog from "@/components/audit/CancelamentosAuditDialog";
import { magentoResultFailure } from "@/lib/magento-result";
import { edgeErrorMessage } from "@/lib/edgeError";
import { saleValue, statusClass, isReturnSale } from "@/lib/salesRules";
import { useMagentoSalesSplit, MagentoSplitStrip } from "@/lib/magentoSalesSplit";
import { SalesBreakdownsMain, SalesBreakdownsMore } from "@/components/SalesBreakdowns";
import { useCachedData } from "@/hooks/useCachedData";
import { format, startOfMonth, endOfMonth, getDaysInMonth, getDate, startOfWeek, addDays, parseISO } from "date-fns";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { SellerPerformanceCards } from "@/components/SellerPerformanceCards";
import BusinessHealthCard from "@/components/BusinessHealthCard";
import { supabase } from "@/integrations/supabase/client";
import { streamEdge } from "@/lib/edge-functions";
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
  ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Area, AreaChart, Line, LineChart, Legend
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
  ensureUniqueOrderIds,
  normalizeSheetIdentifier,
} from "@/lib/google-sheets";
import { openExternalProductUrl } from "@/lib/external-links";
import {
  getCacheString,
  getGlobalRefreshAt,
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
  requisicao_parceiro?: string;
}

const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const YEARS = Array.from({ length: new Date().getFullYear() + 4 - 2024 + 1 }, (_, i) => 2024 + i); // 2024 até 4 anos à frente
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
const SALES_SELECT_FIELDS = "id,numero_pedido,data_pedido,vendedora,cliente,valor_total,valor_sem_frete,valor_frete,status,empresa,canal,estado,cidade,forma_pagto,categoria,matriz_filial,tipo_cliente,icms_uf_destino,requisicao_parceiro,magento_order_id";
const SHEETS_URL_KEY = "relatorios_sheets_url";
const SHEETS_GID_KEY = "relatorios_sheets_gid";

const WarRoomPage = () => {
  const { filterSales, canSeeAll, allowedSellers, filterReady } = useSalesFilter();
  const { startSync, updateProgress, endSync } = useSync();
  const { canAudit, canUpload } = useAuth();
  const [auditVendedor, setAuditVendedor] = useState<string | null>(null);
  const { sellerAssignment } = useAuth();
  const { logAction } = useActivityLog();
  const { consumeToken, hasTokens, tokensRemaining, refreshTokens } = useAiTokens();
  const [selectedSeller, setSelectedSeller] = useState<string>("__all__");
  const [expandedDevSeller, setExpandedDevSeller] = useState<string | null>(null);
  const [showTodayBreakdown, setShowTodayBreakdown] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedDayFilter, setSelectedDayFilter] = useState<string | null>(null);
  const [todayViewDate, setTodayViewDate] = useState<string>(() => format(new Date(), "yyyy-MM-dd"));
  const [isTodayModalOpen, setIsTodayModalOpen] = useState(false);
  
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
      const { data, error } = await supabase.from("sales_orders").select(SALES_SELECT_FIELDS).order("id", { ascending: true }).range(from, from + batchSize - 1);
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
        const { data, error } = await supabase.from("sales_orders").select(SALES_SELECT_FIELDS).order("id", { ascending: true }).range(from, from + batchSize - 1);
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
      if (ts && Date.now() - Number(ts) < 5 * 60 * 1000 && Number(ts) >= getGlobalRefreshAt()) return;
    } catch {}

    startSync("Atualizando dados");
    try {
      const allRows: SalesOrder[] = [];
      let from = 0;
      const batchSize = 1000;
      let batchCount = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select(SALES_SELECT_FIELDS).order("id", { ascending: true }).range(from, from + batchSize - 1);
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
          valor_unitario: Number(r.valorUnitario || r.valorSemFrete) || 0,
          valor_total: Number(r.valorSemFrete) || 0,
          valor_sem_frete: Number(r.valorSemFrete) || 0,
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

      const mapped = ensureUniqueOrderIds(dedupeSalesOrderUpserts(rawMapped));

      if (mapped.length === 0) throw new Error("Nenhuma venda válida foi encontrada. Confira as colunas de data, pedido e SKU da planilha.");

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
      // A função processa um lote por chamada; continua enquanto houver mais páginas (com trava de segurança).
      let page = 1, total = 0, guard = 0;
      while (guard++ < 60) {
        const { data, error } = await supabase.functions.invoke("magento-sync-orders", {
          body: { startDate: start, endDate: end, currentPage: page, maxPages: 1 }
        });
        if (error) throw new Error(await edgeErrorMessage(error));
        const failure = magentoResultFailure(data);
        if (failure) throw new Error(await edgeErrorMessage({ message: failure }));
        if (data?.cached) {
          toast({ title: "Dados já atualizados", description: data.message });
          await loadData(true);
          return;
        }
        total += Number(data?.count || 0);
        if (typeof updateProgress === "function") updateProgress(Math.min(90, guard * 10));
        if (!data?.hasMore || !data?.nextPage) break;
        if (guard >= 60) throw new Error("Limite de lotes atingido; a sincronização ainda não foi concluída.");
        page = data.nextPage;
      }
      toast({
        title: "Sincronização Magento concluída",
        description: `${total} pedidos atualizados para o período selecionado.`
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
    // A planilha é sincronizada pelo "Atualizar Tudo" (global); aqui só recarrega os dados do banco ao terminar.
    const systemSyncCompleted = () => { void loadData(true); };

    window.addEventListener("nexus:sales-cache-updated", hydrateLatestCache);
    window.addEventListener("nexus:system-sync-completed", systemSyncCompleted);
    return () => {
      window.removeEventListener("nexus:sales-cache-updated", hydrateLatestCache);
      window.removeEventListener("nexus:system-sync-completed", systemSyncCompleted);
    };
  }, [loadData]);

  const [aiAnalysis, setAiAnalysis] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [coachAnalysis, setCoachAnalysis] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachNicho, setCoachNicho] = useState("");
  const [ceoAnalysis, setCeoAnalysis] = useState("");
  const [ceoLoading, setCeoLoading] = useState(false);
  const [sellerGoals, setSellerGoals] = useState<Array<{ vendedor: string; meta_valor: number; meta_semanal: number; bonus_semanal: number; canal: string }>>([]);
  const [freightProfit, setFreightProfit] = useState<{ receita: number; custo: number }>({ receita: 0, custo: 0 });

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

  // Ranking & Vendedores segue o mesmo filtro ja existente no War Room
  // (Mensal = mes/ano selecionados, Personalizado = intervalo custom).
  const rankingMonth = filterMode === "month" ? selectedMonth : customFrom.getMonth();
  const rankingYear = filterMode === "month" ? selectedYear : customFrom.getFullYear();

  const rankingPeriodLabel = filterMode === "month"
    ? `${MONTHS[rankingMonth]} ${rankingYear}`
    : `${format(customFrom, "dd/MM/yyyy")} a ${format(customTo, "dd/MM/yyyy")}`;
  const rankingDateFromStr = filterMode === "month"
    ? format(new Date(selectedYear, selectedMonth, 1), "yyyy-MM-dd")
    : format(customFrom, "yyyy-MM-dd");
  const rankingDateToStr = filterMode === "month"
    ? format(endOfMonth(new Date(selectedYear, selectedMonth, 1)), "yyyy-MM-dd")
    : format(customTo, "yyyy-MM-dd");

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

  const rankingVendasFiltered = useMemo(() => {
    let result = allData.filter((d) => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < rankingDateFromStr || date > rankingDateToStr) return false;
      if (d.categoria === "Interna") return false;
      return statusClass(d) === "faturada";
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
          .gte("updated_at", fromStr)
          .lte("updated_at", toStr);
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
            const v = 0.5;
            const daysLeft = v > 0 ? i.qty / v : 999;
            return { ...i, velocity: v, daysLeft };
          }));
        }

        const { data: comp } = await supabase.from("magento_competitor_prices").select("*");
        setCompetitors(comp || []);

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
          
          setInventory(prev => prev.map(item => {
            const salesCount = skuSales[item.sku] || 0;
            const velocity = salesCount / 30;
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
    
    if (inventorySearch) {
      const s = inventorySearch.toLowerCase();
      result = result.filter(i => 
        (i.sku || "").toLowerCase().includes(s) || 
        (i.product_name || "").toLowerCase().includes(s)
      );
    }
    
    if (inventoryFilter === "critical") {
      result = result.filter(i => i.daysLeft < 7 && i.qty > 0);
    } else if (inventoryFilter === "high_velocity") {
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

  const filteredNoDayFilter = useMemo(() => {
    if (selectedSeller === "__all__") return dateFiltered;
    return dateFiltered.filter(d => d.vendedora === selectedSeller);
  }, [dateFiltered, selectedSeller]);

  const availableSellers = useMemo(() => {
    const sellers = new Set<string>();
    sellerGoals.forEach(g => sellers.add(g.vendedor));
    dateFiltered.forEach(d => { if (d.vendedora) sellers.add(d.vendedora); });
    return Array.from(sellers).sort();
  }, [sellerGoals, dateFiltered]);

  const filteredGoals = useMemo(() => {
    if (selectedSeller === "__all__") return sellerGoals;
    return sellerGoals.filter(g => g.vendedor === selectedSeller);
  }, [sellerGoals, selectedSeller]);

  const getValor = (d: SalesOrder) => saleValue(d);
  const totalFaturada = filtered.filter(d => statusClass(d) === "faturada").reduce((s, d) => s + getValor(d), 0);
  const totalCancelada = filtered.filter(d => statusClass(d) === "cancelada").reduce((s, d) => s + getValor(d), 0);
  const totalDevolvida = filtered.filter(d => statusClass(d) === "devolvida").reduce((s, d) => s + getValor(d), 0);
  const totalCalculada = filtered.filter(d => d.status === "Calculada").reduce((s, d) => s + getValor(d), 0);
  const totalGeral = totalFaturada + totalCancelada + totalDevolvida + totalCalculada;
  const totalVendas = totalFaturada;
  const faturadas = filtered.filter(d => statusClass(d) === "faturada");
  const faturadasValidas = useMemo(() => filtered.filter(d => statusClass(d) === "faturada" && d.categoria !== "Interna"), [filtered]);
  const splitPeriodo = useMagentoSalesSplit(faturadasValidas, saleValue);
  const rowsHoje = useMemo(() => allData.filter(d => d.data_pedido?.substring(0, 10) === todayViewDate && statusClass(d) === "faturada" && d.categoria !== "Interna"), [allData, todayViewDate]);
  const splitHoje = useMagentoSalesSplit(rowsHoje, saleValue);
  const numPedidos = new Set(faturadas.map(d => d.numero_pedido).filter(Boolean)).size;
  const numClientes = new Set(faturadas.map(d => d.cliente).filter(Boolean)).size;
  const ticketMedio = numPedidos > 0 ? totalVendas / numPedidos : 0;

  // Faturadas com valor total mas sem "valor sem frete": contam R$ 0 pela regra e precisam de correção na origem.
  const semFreteFaltando = faturadas.filter(d => !(Number(d.valor_sem_frete) > 0) && Number(d.valor_total) > 0).length;

  const todayStr = todayViewDate;
  const vendaHoje = allData
    .filter(d => d.data_pedido?.substring(0, 10) === todayStr && statusClass(d) === "faturada" && d.categoria !== "Interna")
    .reduce((s, d) => s + getValor(d), 0);
  const pedidosHoje = new Set(allData.filter(d => d.data_pedido?.substring(0, 10) === todayStr && statusClass(d) === "faturada" && d.categoria !== "Interna").map(d => d.numero_pedido)).size;

  const todayBreakdown = useMemo(() => {
    const todaySales = allData.filter(d => d.data_pedido?.substring(0, 10) === todayStr && statusClass(d) === "faturada" && d.categoria !== "Interna");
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

  const vendasFiltered = filtered.filter(d => statusClass(d) === "faturada");

  const cancelamentosBreakdown = useMemo(() => {
    const canceladas = filtered.filter(d => statusClass(d) === "cancelada");
    const devInteg = filtered.filter(d => (statusClass(d) === "devolvida" && d.status !== "Dev. Parc."));
    const devParc = filtered.filter(d => d.status === "Dev. Parc.");
    const allNeg = [...canceladas, ...devInteg, ...devParc];

    const totalCanc = canceladas.reduce((s, d) => s + getValor(d), 0);
    const totalDevI = devInteg.reduce((s, d) => s + getValor(d), 0);
    const totalDevP = devParc.reduce((s, d) => s + getValor(d), 0);
    const totalAll = totalCanc + totalDevI + totalDevP;

    const byVendedor: Record<string, { cancelada: number; devInteg: number; devParc: number; total: number; nfs: string[] }> = {};
    allNeg.forEach(d => {
      const v = d.vendedora || "N/A";
      if (!byVendedor[v]) byVendedor[v] = { cancelada: 0, devInteg: 0, devParc: 0, total: 0, nfs: [] };
      const val = getValor(d);
      if (statusClass(d) === "cancelada") byVendedor[v].cancelada += val;
      else if ((statusClass(d) === "devolvida" && d.status !== "Dev. Parc.")) byVendedor[v].devInteg += val;
      else if (d.status === "Dev. Parc.") byVendedor[v].devParc += val;
      byVendedor[v].total += val;
      if (d.numero_pedido && !byVendedor[v].nfs.includes(d.numero_pedido)) byVendedor[v].nfs.push(d.numero_pedido);
    });

    const rows = Object.entries(byVendedor)
      .map(([vendedor, data]) => ({ vendedor, ...data }))
      .sort((a, b) => b.total - a.total);

    return { totalCanc, totalDevI, totalDevP, totalAll, rows, count: allNeg.length };
  }, [filtered]);

  const prevVendasFiltered = useMemo(() => {
    const prevDateFrom = dateFromStr.replace(/^\d{4}/, String(parseInt(dateFromStr.substring(0, 4)) - 1));
    const prevDateTo = dateToStr.replace(/^\d{4}/, String(parseInt(dateToStr.substring(0, 4)) - 1));
    return allData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < prevDateFrom || date > prevDateTo) return false;
      if (d.categoria === "Interna") return false;
      if (statusClass(d) === "devolvida") return false;
      return true;
    });
  }, [allData, dateFromStr, dateToStr]);

  const byVendedora = Object.entries(
    vendasFiltered.reduce((acc, d) => { const k = d.vendedora || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value }));

  const byCanal = Object.entries(
    vendasFiltered.filter(d => d.categoria && d.categoria.trim() !== "" && d.categoria !== "Interna").reduce((acc, d) => { const k = d.categoria!; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));

  // Vendas por SETOR (Tele Vendas, Site, Mercado Livre…): faturado − devoluções; cancelamentos e devoluções listados por NF.
  const bySetor = (() => {
    type Row = { setor: string; pedidos: Set<string>; faturado: number; cancelado: number; devolvido: number; nfsNeg: { nf: string; tipo: string; valor: number }[] };
    const map = new Map<string, Row>();
    filtered.forEach((d) => {
      if (String(d.categoria || "").trim().toLowerCase() === "interna") return;
      const sc = statusClass(d);
      if (sc === "outro") return;
      const setor = String(d.categoria || d.canal || "").trim() || "(sem setor)";
      const r = map.get(setor) || { setor, pedidos: new Set<string>(), faturado: 0, cancelado: 0, devolvido: 0, nfsNeg: [] };
      const v = getValor(d);
      if (sc === "faturada") { r.faturado += v; r.pedidos.add(String(d.numero_pedido ?? "")); }
      else if (sc === "cancelada") { r.cancelado += v; r.nfsNeg.push({ nf: String(d.numero_pedido || "sem NF"), tipo: "Cancelada", valor: v }); }
      else { r.devolvido += v; r.nfsNeg.push({ nf: String(d.numero_pedido || "sem NF"), tipo: d.status || "Devolvida", valor: v }); }
      map.set(setor, r);
    });
    const rows = [...map.values()].map((r) => ({ ...r, pedidos: r.pedidos.size, liquido: r.faturado - r.devolvido })).sort((a, b) => b.liquido - a.liquido);
    const total = rows.reduce((a, r) => ({ faturado: a.faturado + r.faturado, cancelado: a.cancelado + r.cancelado, devolvido: a.devolvido + r.devolvido, liquido: a.liquido + r.liquido, pedidos: a.pedidos + r.pedidos }), { faturado: 0, cancelado: 0, devolvido: 0, liquido: 0, pedidos: 0 });
    return { rows, total };
  })();

  const byDia = (() => {
    const map: Record<number, { faturada: number; cancelada: number; devInteg: number; devParc: number }> = {};
    filteredNoDayFilter.forEach(d => {
      const day = parseInt(d.data_pedido?.substring(8, 10) || "0");
      if (day === 0) return;
      if (!map[day]) map[day] = { faturada: 0, cancelada: 0, devInteg: 0, devParc: 0 };
      const val = getValor(d);
      if (statusClass(d) === "cancelada") map[day].cancelada += val;
      else if ((statusClass(d) === "devolvida" && d.status !== "Dev. Parc.")) map[day].devInteg += val;
      else if (d.status === "Dev. Parc.") map[day].devParc += val;
      else if (statusClass(d) === "faturada") map[day].faturada += val;
    });
    // Mesmo período do ano anterior (mesmas datas, -1 ano), só faturado, mesmo vendedor.
    const shift = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    const prevFrom = shift(dateFromStr), prevTo = shift(dateToStr);
    const prev: Record<number, number> = {};
    allData.forEach(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < prevFrom || date > prevTo || d.categoria === "Interna") return;
      if (selectedSeller !== "__all__" && d.vendedora !== selectedSeller) return;
      if (statusClass(d) !== "faturada") return;
      const day = parseInt(date.substring(8, 10));
      prev[day] = (prev[day] || 0) + getValor(d);
    });
    const days = new Set<number>([...Object.keys(map).map(Number), ...Object.keys(prev).map(Number)]);
    return [...days].sort((a, b) => a - b).map((day) => {
      const v = map[day] || { faturada: 0, cancelada: 0, devInteg: 0, devParc: 0 };
      return { day: `${day}`, ...v, total: v.faturada - v.cancelada - v.devInteg - v.devParc, anoAnterior: prev[day] || 0 };
    });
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
          statusClass(d) === "faturada" &&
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

      const resp = await streamEdge("analyze-seller-pace", {
        body: { sellers, nicho: coachNicho || undefined },
      });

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

      const prevYear = rankingYear - 1;
      const prevDateFrom = format(new Date(prevYear, rankingMonth, 1), "yyyy-MM-dd");
      const prevDateTo = format(endOfMonth(new Date(prevYear, rankingMonth, 1)), "yyyy-MM-dd");
      const prevPeriodLabel = `${MONTHS[rankingMonth]} ${prevYear}`;
      const prevPeriodSales = allData.filter(d => {
        const date = d.data_pedido?.substring(0, 10);
        return date && date >= prevDateFrom && date <= prevDateTo && statusClass(d) === "faturada" && d.categoria !== "Interna";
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
            statusClass(d) === "faturada" &&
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

      const resp = await streamEdge("analyze-ceo-team", {
        body: {
          sellers,
          periodLabel: rankingPeriodLabel,
          freightProfit: { receita: freightProfit.receita, custo: freightProfit.custo, lucro: freightProfit.receita - freightProfit.custo },
          cancelamentos: {
            totalCanc: cancelamentosBreakdown.totalCanc,
            totalDevI: cancelamentosBreakdown.totalDevI,
            totalDevP: cancelamentosBreakdown.totalDevP,
            totalAll: cancelamentosBreakdown.totalAll,
            count: cancelamentosBreakdown.count,
            byVendedor: cancelamentosBreakdown.rows.slice(0, 10),
          },
        },
      });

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
  }, [filteredRankingGoals, rankingVendasFiltered, allData, rankingYear, rankingMonth, rankingPeriodLabel, freightProfit, cancelamentosBreakdown]);

  const byFormaPagto = Object.entries(
    vendasFiltered.reduce((acc, d) => { const k = d.forma_pagto || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
  ).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));

  const vendedorByCanalData = useMemo(() => {
    const map: Record<string, Record<string, number>> = {};
    const f = vendasFiltered.filter(d => statusClass(d) === "faturada" && d.categoria && d.categoria.trim() !== "" && d.categoria !== "Interna");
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
      const prevFaturada = prevFiltered.filter(d => statusClass(d) === "faturada").reduce((s, d) => s + getValor(d), 0);
      const prevCancelada = prevFiltered.filter(d => statusClass(d) === "cancelada").reduce((s, d) => s + getValor(d), 0);
      const prevDevolvida = prevFiltered.filter(d => statusClass(d) === "devolvida").reduce((s, d) => s + getValor(d), 0);
      const prevVendas = prevFaturada + prevCancelada;
      const prevPedidos = new Set(prevFiltered.map(d => d.numero_pedido).filter(Boolean)).size;
      const prevVendasF = prevFiltered.filter(d => statusClass(d) !== "devolvida");
      const prevByVendedor = Object.entries(
        prevVendasF.reduce((acc, d) => { const k = d.vendedora || "N/A"; acc[k] = (acc[k] || 0) + getValor(d); return acc; }, {} as Record<string, number>)
      ).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value }));

      const previousPeriod = {
        periodo: `${format(compStart, "dd/MM/yyyy")} a ${format(compEnd, "dd/MM/yyyy")}`,
        faturada: prevFaturada, cancelada: prevCancelada, devolvida: prevDevolvida,
        vendas_liquido: prevVendas, num_pedidos: prevPedidos,
        por_vendedor: prevByVendedor,
      };

      const resp = await streamEdge("analyze-sales", {
        body: { currentPeriod, previousPeriod, periodLabel },
      });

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

  // Atual × sem pendentes de validação (por vendedor + canal): meta, faixa de comissão e valor a receber.
  const pendingNfs = usePendingNfs(rankingVendasFiltered);
  const commissionRates = useCommissionRates();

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

    const goalRows = Array.from(goalsBySellerChannel.values())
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
          .filter((sale) => statusClass(sale) === "faturada")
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
          return date >= currentWeekStartStr && date <= currentWeekEndStr && statusClass(sale) === "faturada";
        });
        const weekReal = weekSales.reduce((sum, sale) => sum + getValor(sale), 0);
        const weekMeta = goal.meta_semanal || 0;
        const weekPct = weekMeta > 0 ? Math.round((weekReal / weekMeta) * 100) : 0;

        return {
          vendedor: goal.vendedor,
          canal: goal.canal || "Geral",
          meta,
          faturado,
          realizado,
          pct,
          falta,
          mediadiaria: Math.round(dailyAvg),
          projecao: Math.round(projected),
          diasRestantes: Math.max(0, totalDays - daysElapsed),
          vaiBater: willHit,
          weekReal,
          weekPct,
          semMeta: false,
        };
      });

    // Vendas faturadas que nenhuma meta cadastrada cobre (vendedor sem meta ou canal fora das metas dele):
    // entram numa linha "Sem meta" para o ranking fechar com o card Total Faturado.
    const goals = Array.from(goalsBySellerChannel.values());
    const covered = (sale: (typeof rankingVendasFiltered)[number]) => goals.some((g) => {
      if (g.vendedor !== sale.vendedora) return false;
      const key = (g.canal || "").trim().toLowerCase();
      if (!key) return true;
      return (sale.categoria || "").trim().toLowerCase() === key || (sale.canal || "").trim().toLowerCase() === key;
    });
    const orphan = new Map<string, { vendedor: string; canal: string; faturado: number; weekReal: number }>();
    rankingVendasFiltered.forEach((sale) => {
      if (covered(sale)) return;
      const vendedor = sale.vendedora || "Sem vendedor";
      const canal = (sale.canal || sale.categoria || "Sem canal").trim();
      const k = `${vendedor}::${canal.toLowerCase()}`;
      const cur = orphan.get(k) || { vendedor, canal, faturado: 0, weekReal: 0 };
      const v = getValor(sale);
      cur.faturado += v;
      const date = sale.data_pedido?.substring(0, 10);
      if (date && date >= currentWeekStartStr && date <= currentWeekEndStr) cur.weekReal += v;
      orphan.set(k, cur);
    });
    const orphanRows = Array.from(orphan.values()).map((o) => ({
      vendedor: o.vendedor,
      canal: `${o.canal} (sem meta)`,
      meta: 0,
      faturado: o.faturado,
      realizado: o.faturado,
      pct: 0,
      falta: 0,
      mediadiaria: Math.round(o.faturado / daysElapsed),
      projecao: Math.round((o.faturado / daysElapsed) * totalDays),
      diasRestantes: Math.max(0, totalDays - daysElapsed),
      vaiBater: false,
      weekReal: o.weekReal,
      weekPct: 0,
      semMeta: true,
    }));

    return [...goalRows, ...orphanRows].sort((a, b) => (a.semMeta === b.semMeta ? b.pct - a.pct || b.faturado - a.faturado : a.semMeta ? 1 : -1));
  }, [filteredRankingGoals, rankingVendasFiltered, rankingYear, rankingMonth]);

  const rankingExtra = useMemo(() => {
    const map = new Map<string, { pend: number; nfs: number; liqAtual: number; liqSem: number; atual: ReturnType<typeof tierFor>; sem: ReturnType<typeof tierFor> }>();
    rankingByChannel.forEach((row: any) => {
      if (row.semMeta) return;
      const nc = String(row.canal === "Geral" ? "" : row.canal || "").trim().toLowerCase();
      const match = (sale: any) =>
        sale.vendedora === row.vendedor &&
        (!nc || String(sale.categoria || "").trim().toLowerCase() === nc || String(sale.canal || "").trim().toLowerCase() === nc);
      const rows = rankingVendasFiltered.filter(match);
      const pendRows = rows.filter((r) => pendingNfs.has(String(r.numero_pedido ?? "").trim()));
      const pend = pendRows.reduce((sum, r) => sum + getValor(r), 0);
      const devs = returnsTotal(allData.filter((d) => {
        const date = d.data_pedido?.substring(0, 10);
        return !!date && date >= rankingDateFromStr && date <= rankingDateToStr && isReturnSale(d) && match(d);
      }));
      const comm = findCommission(commissionRates, row.vendedor, row.canal === "Geral" ? "" : row.canal);
      // Meta pelo faturado válido (igual ao Ranking e ao Relatório de Pagamento); a devolução abate só o valor da comissão.
      const liqAtual = row.faturado;
      const liqSem = row.faturado - pend;
      map.set(`${row.vendedor}::${row.canal}`, {
        pend, nfs: new Set(pendRows.map((r) => r.numero_pedido)).size, liqAtual, liqSem,
        atual: tierFor(comm, liqAtual, row.meta, devs), sem: tierFor(comm, liqSem, row.meta, devs),
      });
    });
    return map;
  }, [rankingByChannel, rankingVendasFiltered, pendingNfs, commissionRates, allData, rankingDateFromStr, rankingDateToStr]);

  return (
    <div className="nexus-page min-w-0 overflow-x-hidden p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader title="War Room" subtitle="Centro de comando comercial · vendas, equipa e operação" />
        <section className="hidden sm:block mb-5 rounded-2xl border border-border bg-gradient-to-r from-card via-card to-primary/5 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="hidden sm:block">
              <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-muted-foreground">Visão de gestão</p>
              <h2 className="mt-1 text-lg font-semibold text-foreground">A operação comercial, num só lugar</h2>
              <p className="mt-1 text-sm text-muted-foreground">Acompanha faturação, actividade diária, desempenho da equipa e sincronização das fontes.</p>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] sm:gap-2 sm:text-xs">
              <span className="rounded-full border border-border bg-background px-2.5 py-1 sm:px-3 sm:py-1.5 text-muted-foreground">{rankingPeriodLabel}</span>
              <span className="rounded-full border border-border bg-background px-2.5 py-1 sm:px-3 sm:py-1.5 text-muted-foreground">{selectedSeller === "__all__" ? "Todos os vendedores" : selectedSeller}</span>
              <span className={cn("rounded-full border px-2.5 py-1 sm:px-3 sm:py-1.5", syncing || sheetSyncing || magentoSyncing ? "border-amber-500/30 bg-amber-500/10 text-amber-700" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700")}>
                {syncing || sheetSyncing || magentoSyncing ? "Sincronização em curso" : "Dados carregados"}
              </span>
            </div>
          </div>
        </section>

        {/* Filters */}
        <div className="grid grid-cols-3 gap-2 mb-3 md:mb-6 md:flex md:flex-row md:gap-4 md:items-end bg-card p-3 md:p-4 rounded-xl border border-border shadow-sm">
          <div className="col-span-3 min-w-0 flex-1">
            <Label className="text-muted-foreground uppercase tracking-widest mb-1 md:mb-2 block text-[10px] md:text-xs">Vendedor</Label>
            <Select value={selectedSeller} onValueChange={setSelectedSeller}>
              <SelectTrigger className="h-9 px-2 text-[13px] md:h-10 md:px-3 md:text-sm">
                <SelectValue placeholder="Selecione um vendedor" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos os Vendedores</SelectItem>
                {availableSellers.map((v) => (
                  <SelectItem key={v} value={v}>{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className={cn("min-w-0 flex-1", filterMode !== "month" && "col-span-3")}>
            <Label className="text-muted-foreground uppercase tracking-widest mb-1 md:mb-2 block text-[10px] md:text-xs">Período</Label>
            <Select value={filterMode} onValueChange={(v: any) => setFilterMode(v)}>
              <SelectTrigger className="h-9 px-2 text-[13px] md:h-10 md:px-3 md:text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="month">Mensal</SelectItem>
                <SelectItem value="custom">Personalizado</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {filterMode === "month" ? (
            <>
              <div className="min-w-0 flex-1">
                <Label className="text-muted-foreground uppercase tracking-widest mb-1 md:mb-2 block text-[10px] md:text-xs">Mês</Label>
                <Select value={selectedMonth.toString()} onValueChange={(v) => setSelectedMonth(parseInt(v))}>
                  <SelectTrigger className="h-9 px-2 text-[13px] md:h-10 md:px-3 md:text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((m, i) => (
                      <SelectItem key={i} value={i.toString()}>{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 flex-1">
                <Label className="text-muted-foreground uppercase tracking-widest mb-1 md:mb-2 block text-[10px] md:text-xs">Ano</Label>
                <Select value={selectedYear.toString()} onValueChange={(v) => setSelectedYear(parseInt(v))}>
                  <SelectTrigger className="h-9 px-2 text-[13px] md:h-10 md:px-3 md:text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {YEARS.map((y) => (
                      <SelectItem key={y} value={y.toString()}>{y}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : (
            <div className="col-span-3 flex-1 flex gap-2">
              <div className="min-w-0 flex-1">
                <Label className="text-muted-foreground uppercase tracking-widest mb-1 md:mb-2 block text-[10px] md:text-xs">De</Label>
                <Input type="date" value={format(customFrom, "yyyy-MM-dd")} onChange={(e) => setCustomFrom(parseISO(e.target.value))} className="h-9 md:h-10" />
              </div>
              <div className="min-w-0 flex-1">
                <Label className="text-muted-foreground uppercase tracking-widest mb-1 md:mb-2 block text-[10px] md:text-xs">Até</Label>
                <Input type="date" value={format(customTo, "yyyy-MM-dd")} onChange={(e) => setCustomTo(parseISO(e.target.value))} className="h-9 md:h-10" />
              </div>
            </div>
          )}

          <div className="col-span-3 flex gap-2">
            <Button onClick={() => loadData(true)} disabled={loading} variant="outline" className="h-9 flex-1 gap-1.5 px-2 text-xs md:h-10 md:flex-none md:gap-2 md:px-4 md:text-sm">
              <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
              <span>Atualizar</span>
            </Button>
            <Button onClick={() => syncFromMagento()} disabled={magentoSyncing} className="h-9 flex-1 gap-1.5 px-2 text-xs md:h-10 md:flex-none md:gap-2 md:px-4 md:text-sm bg-[#f46f25] hover:bg-[#d85e1c] text-white">
              <ShoppingCart className={cn("w-4 h-4", magentoSyncing && "animate-spin")} />
              <span>Magento</span>
            </Button>
            {canUpload && (
              <Button onClick={() => syncFromSheet(false)} disabled={sheetSyncing} className="h-9 flex-1 gap-1.5 px-2 text-xs md:h-10 md:flex-none md:gap-2 md:px-4 md:text-sm bg-[#0f9d58] hover:bg-[#0b8043] text-white">
                <RefreshCw className={cn("w-4 h-4", sheetSyncing && "animate-spin")} />
                <span>Planilha</span>
              </Button>
            )}
          </div>
        </div>

        {/* KPIs Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 mb-4 sm:mb-6">
          <AnimatedCard delay={0.1} className="col-span-2 sm:col-span-1 rounded-xl border border-border bg-card p-3 sm:p-4 relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
              <DollarSign className="w-16 h-16" />
            </div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1 sm:mb-2">Total Faturado</div>
            <div className="text-2xl sm:text-3xl font-mono font-bold text-primary">{formatCurrency(totalFaturada)}</div>
            <div className="text-xs text-muted-foreground mt-1">{numPedidos} pedidos • TM: {formatCurrency(ticketMedio)}</div>
            {semFreteFaltando > 0 && <div className="text-[10px] text-amber-600 mt-1">⚠ {semFreteFaltando} itens faturados sem valor sem frete (contam R$ 0)</div>}
          </AnimatedCard>

          <AnimatedCard delay={0.15} className="col-span-2 sm:col-span-1 rounded-xl border border-border bg-card p-3 sm:p-4 relative group cursor-pointer hover:border-primary/50 transition-colors" onClick={() => setIsTodayModalOpen(true)}>
            <div className="flex items-center justify-between mb-1.5 sm:mb-3">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Vendas do Dia</span>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="h-6 text-[10px] px-2 gap-1 border-dashed" onClick={(e) => e.stopPropagation()}>
                      <CalendarIcon className="w-3 h-3" />
                      {format(parseISO(todayViewDate), "dd/MM/yyyy")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={parseISO(todayViewDate)}
                      onSelect={(date) => {
                        if (date) setTodayViewDate(format(date, "yyyy-MM-dd"));
                      }}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary group-hover:scale-110 transition-transform">
                <ShoppingCart className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl sm:text-2xl font-mono font-bold text-primary">{formatCurrency(vendaHoje)}</div>
            <div className="text-xs text-foreground/80 font-medium mt-1 flex items-center gap-1">
              <span>{pedidosHoje} pedidos faturados</span>
              <Eye className="w-3 h-3 ml-auto opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="text-xs text-foreground/80 font-medium mt-1">Notas ligadas ao Magento: {splitHoje.magento.orders} de {splitHoje.total.orders} pedidos ({formatCurrency(splitHoje.magento.value)}) · Fora: {splitHoje.outside.orders}</div>
          </AnimatedCard>

          <AnimatedCard delay={0.2} className="rounded-xl border border-border bg-card p-3 sm:p-4 relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
              <AlertTriangle className="w-16 h-16" />
            </div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1 sm:mb-2">Cancelamentos</div>
            <div className="text-base sm:text-3xl font-mono font-bold text-destructive">{formatCurrency(totalCancelada)}</div>
            <div className="text-xs text-muted-foreground mt-1">Impacto direto no faturamento</div>
          </AnimatedCard>

          <AnimatedCard delay={0.25} className="rounded-xl border border-border bg-card p-3 sm:p-4 relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
              <RefreshCw className="w-16 h-16" />
            </div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1 sm:mb-2">Devoluções</div>
            <div className="text-base sm:text-3xl font-mono font-bold text-orange-500">{formatCurrency(totalDevolvida)}</div>
            <div className="text-xs text-muted-foreground mt-1">Produtos retornados</div>
          </AnimatedCard>
        </div>

        <MagentoSplitStrip split={splitPeriodo} title={`Origem das vendas — ${periodLabel}`} />

        <section className="mb-6 space-y-3">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="nexus-eyebrow">Resumo da equipa</p>
              <h2 className="text-lg font-semibold text-foreground">Desempenho rápido por vendedor</h2>
              <p className="text-sm text-muted-foreground">Resumo semanal e mensal por vendedor, com percentagem da meta mensal.</p>
            </div>
            <span className="text-xs text-muted-foreground">Visão rápida · detalhes no separador Ranking & Vendedores</span>
          </div>
          <SellerPerformanceCards data={allData} goals={rankingGoals} variant="overview" />
        </section>
        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList className="bg-card border border-border w-full flex-wrap h-auto p-1">
            <TabsTrigger value="overview">Visão Geral</TabsTrigger>
            <TabsTrigger value="vendedores">Ranking & Vendedores</TabsTrigger>
            <TabsTrigger value="canais">Canais & Setores</TabsTrigger>
            <TabsTrigger value="ai">Análise de IA</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            <AnimatedCard className="nexus-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <h3 className="text-sm font-bold">Vendas por setor</h3>
                <span className="text-xs text-muted-foreground">{periodLabel}</span>
              </div>
              <p className="text-xs text-muted-foreground mb-3">Líquido = faturado − devoluções. Cancelamentos e devoluções aparecem por NF; NF refeita continua contando como nova venda do setor.</p>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-muted/50 border-b">
                      <th className="p-2 text-left font-mono uppercase text-muted-foreground">Setor</th>
                      <th className="p-2 text-right font-mono uppercase text-muted-foreground">Pedidos</th>
                      <th className="p-2 text-right font-mono uppercase text-muted-foreground">Faturado</th>
                      <th className="p-2 text-right font-mono uppercase text-destructive">Cancelado</th>
                      <th className="p-2 text-right font-mono uppercase text-orange-600">Devolvido</th>
                      <th className="p-2 text-right font-mono uppercase text-muted-foreground">Líquido</th>
                      <th className="p-2 text-right font-mono uppercase text-muted-foreground">% do total</th>
                      <th className="p-2 text-left font-mono uppercase text-muted-foreground">NFs canceladas / devolvidas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bySetor.rows.map((r) => (
                      <tr key={r.setor} className="border-b hover:bg-muted/20">
                        <td className="p-2 font-semibold">{r.setor}</td>
                        <td className="p-2 text-right font-mono">{r.pedidos}</td>
                        <td className="p-2 text-right font-mono">{formatCurrency(r.faturado)}</td>
                        <td className="p-2 text-right font-mono text-destructive">{r.cancelado > 0 ? formatCurrency(r.cancelado) : "—"}</td>
                        <td className="p-2 text-right font-mono text-orange-600">{r.devolvido > 0 ? formatCurrency(r.devolvido) : "—"}</td>
                        <td className="p-2 text-right font-mono font-bold text-primary">{formatCurrency(r.liquido)}</td>
                        <td className="p-2 text-right font-mono">{bySetor.total.liquido > 0 ? `${((r.liquido / bySetor.total.liquido) * 100).toFixed(1)}%` : "—"}</td>
                        <td className="p-2 text-muted-foreground" title={r.nfsNeg.map((n) => `NF ${n.nf} ${n.tipo} ${formatCurrency(n.valor)}`).join("\n")}>
                          {r.nfsNeg.length === 0 ? "—" : r.nfsNeg.slice(0, 3).map((n) => `NF ${n.nf} ${n.tipo} ${formatCurrency(n.valor)}`).join(" · ") + (r.nfsNeg.length > 3 ? ` · +${r.nfsNeg.length - 3}` : "")}
                        </td>
                      </tr>
                    ))}
                    {bySetor.rows.length === 0 && (<tr><td colSpan={8} className="p-4 text-center text-muted-foreground">Sem vendas no período.</td></tr>)}
                  </tbody>
                  <tfoot>
                    <tr className="bg-muted/40 font-bold">
                      <td className="p-2">Total</td>
                      <td className="p-2 text-right font-mono">{bySetor.total.pedidos}</td>
                      <td className="p-2 text-right font-mono">{formatCurrency(bySetor.total.faturado)}</td>
                      <td className="p-2 text-right font-mono text-destructive">{formatCurrency(bySetor.total.cancelado)}</td>
                      <td className="p-2 text-right font-mono text-orange-600">{formatCurrency(bySetor.total.devolvido)}</td>
                      <td className="p-2 text-right font-mono text-primary">{formatCurrency(bySetor.total.liquido)}</td>
                      <td className="p-2" colSpan={2}></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </AnimatedCard>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <AnimatedCard className="rounded-xl border border-border bg-card p-5">
                <h3 className="text-sm font-bold mb-4">Faturamento Diário</h3>
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byDia}>
                      <CartesianGrid strokeDasharray="4 5" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="day" tick={{ fontSize: 12 }} />
                      <YAxis tickFormatter={(val) => `R$${val/1000}k`} tick={{ fontSize: 12 }} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(val: number) => formatCurrency(val)} />
                      <Bar dataKey="faturada" name="Faturado" fill="hsl(var(--primary))" radius={[4,4,0,0]} />
                      <Bar dataKey="anoAnterior" name="Mesmo período do ano anterior" fill="hsl(var(--muted-foreground))" fillOpacity={0.55} radius={[4,4,0,0]} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </AnimatedCard>

              <AnimatedCard className="rounded-xl border border-border bg-card p-5">
                <h3 className="text-sm font-bold mb-4">Vendas por Empresa</h3>
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={byEmpresa} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label={(entry) => entry.name}>
                        {byEmpresa.map((_, idx) => <Cell key={`cell-${idx}`} fill={PIE_COLORS[idx % PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} formatter={(val: number) => formatCurrency(val)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </AnimatedCard>
            </div>
            
            <SalesGeographyPanel vendasFiltered={vendasFiltered} prevVendasFiltered={prevVendasFiltered} />

            {/* Widget de Cancelamentos e Devoluções */}
            <AnimatedCard className="rounded-xl border border-destructive/30 bg-card p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-destructive" />
                  <h3 className="text-sm font-bold">Cancelamentos & Devoluções no Período</h3>
                  <span className="text-xs bg-destructive/10 text-destructive px-2 py-0.5 rounded-full font-mono font-bold">
                    {cancelamentosBreakdown.count} ocorrência{cancelamentosBreakdown.count !== 1 ? "s" : ""}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground">{periodLabel}</span>
              </div>

              {/* Resumo por tipo */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                  <div className="text-[10px] font-mono uppercase text-destructive/70 mb-1">NFs Canceladas</div>
                  <div className="text-base font-mono font-bold text-destructive">{formatCurrency(cancelamentosBreakdown.totalCanc)}</div>
                </div>
                <div className="rounded-lg border border-orange-500/20 bg-orange-500/5 p-3">
                  <div className="text-[10px] font-mono uppercase text-orange-600 mb-1">Dev. Integral</div>
                  <div className="text-base font-mono font-bold text-orange-600">{formatCurrency(cancelamentosBreakdown.totalDevI)}</div>
                </div>
                <div className="rounded-lg border border-yellow-500/20 bg-yellow-500/5 p-3">
                  <div className="text-[10px] font-mono uppercase text-yellow-600 mb-1">Dev. Parcial</div>
                  <div className="text-base font-mono font-bold text-yellow-600">{formatCurrency(cancelamentosBreakdown.totalDevP)}</div>
                </div>
                <div className="rounded-lg border border-border bg-secondary/50 p-3">
                  <div className="text-[10px] font-mono uppercase text-muted-foreground mb-1">TOTAL IMPACTO</div>
                  <div className="text-base font-mono font-bold text-foreground">{formatCurrency(cancelamentosBreakdown.totalAll)}</div>
                </div>
              </div>

              {/* Detalhamento por vendedor */}
              {cancelamentosBreakdown.rows.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-4">Nenhum cancelamento ou devolução no período selecionado.</div>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50 border-b">
                        <th className="p-2 text-left font-mono uppercase text-muted-foreground">Vendedor</th>
                        <th className="p-2 text-right font-mono uppercase text-muted-foreground text-destructive">Cancelado</th>
                        <th className="p-2 text-right font-mono uppercase text-muted-foreground text-orange-600">Dev. Integral</th>
                        <th className="p-2 text-right font-mono uppercase text-muted-foreground text-yellow-600">Dev. Parcial</th>
                        <th className="p-2 text-right font-mono uppercase text-muted-foreground">Total</th>
                        <th className="p-2 text-right font-mono uppercase text-muted-foreground">NFs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cancelamentosBreakdown.rows.map((row) => (
                        <tr key={row.vendedor} className={`border-b hover:bg-muted/20 transition-colors ${canAudit ? "cursor-pointer" : ""}`} onClick={canAudit ? () => setAuditVendedor(row.vendedor) : undefined}>
                          <td className="p-2 font-semibold">{row.vendedor}{canAudit && <span className="ml-2 text-[10px] font-normal text-primary underline">ver pedidos</span>}</td>
                          <td className="p-2 text-right text-destructive font-mono">
                            {row.cancelada > 0 ? formatCurrency(row.cancelada) : <span className="text-muted-foreground">—</span>}
                          </td>
                          <td className="p-2 text-right text-orange-600 font-mono">
                            {row.devInteg > 0 ? formatCurrency(row.devInteg) : <span className="text-muted-foreground">—</span>}
                          </td>
                          <td className="p-2 text-right text-yellow-600 font-mono">
                            {row.devParc > 0 ? formatCurrency(row.devParc) : <span className="text-muted-foreground">—</span>}
                          </td>
                          <td className="p-2 text-right font-bold font-mono">{formatCurrency(row.total)}</td>
                          <td className="p-2 text-right text-muted-foreground font-mono">{row.nfs.length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AnimatedCard>
            {canAudit && (
              <CancelamentosAuditDialog open={!!auditVendedor} onOpenChange={(v) => { if (!v) setAuditVendedor(null); }} vendedor={auditVendedor} from={dateFromStr} to={dateToStr} />
            )}
            <SalesBreakdownsMain data={filtered} />
          </TabsContent>

          <TabsContent value="vendedores" className="space-y-6">
            <AnimatedCard className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold">Ranking de Vendas</h3>
                <span className="text-xs text-muted-foreground">Período: {rankingPeriodLabel}</span>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vendedor</TableHead>
                    <TableHead>Canal</TableHead>
                    <TableHead className="text-right">Faturado</TableHead>
                    <TableHead className="text-right">Meta</TableHead>
                    <TableHead className="text-right">% Atingimento</TableHead>
                    <TableHead className="text-center">Status</TableHead>
                    <TableHead className="text-right">A receber (atual)</TableHead>
                    <TableHead className="text-right text-amber-700">Pendente de validação</TableHead>
                    <TableHead className="text-right text-amber-700">Sem pendentes</TableHead>
                    <TableHead className="text-center text-amber-700">Bate a meta?</TableHead>
                    <TableHead className="text-right text-amber-700">A receber s/ pend.</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rankingByChannel.map((row, idx) => { const ex = rankingExtra.get(`${row.vendedor}::${row.canal}`); return (
                    <TableRow key={`${row.vendedor}-${row.canal}`}>
                      <TableCell className="font-bold flex items-center gap-2">
                        <span className="text-xs text-muted-foreground w-4">{idx + 1}º</span>
                        {row.vendedor}
                      </TableCell>
                      <TableCell>{row.canal}</TableCell>
                      <TableCell className="text-right font-mono text-primary">{formatCurrency(row.faturado)}</TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">{row.semMeta ? "—" : formatCurrency(row.meta)}</TableCell>
                      <TableCell className="text-right font-mono font-bold">{row.semMeta ? "—" : `${row.pct}%`}</TableCell>
                      <TableCell className="text-center">
                        <Badge variant={row.semMeta ? "outline" : row.pct >= 100 ? "default" : row.vaiBater ? "secondary" : "destructive"}>
                          {row.semMeta ? "Sem meta" : row.pct >= 100 ? "Meta Batida" : row.vaiBater ? "No Ritmo" : "Abaixo"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono">{ex ? <>{formatCurrency(ex.atual.valor)}<div className="text-[11px] text-muted-foreground">{ex.atual.label}</div></> : "—"}</TableCell>
                      <TableCell className="text-right font-mono text-amber-700">{ex && ex.pend > 0 ? <>− {formatCurrency(ex.pend)}<div className="text-[11px]">{ex.nfs} NF{ex.nfs !== 1 ? "s" : ""}</div></> : "—"}</TableCell>
                      <TableCell className="text-right font-mono">{ex ? <>{formatCurrency(row.faturado - ex.pend)}<div className="text-[11px] text-muted-foreground">{ex.sem.pctMeta.toFixed(1)}% da meta</div></> : "—"}</TableCell>
                      <TableCell className="text-center">{ex ? <span className={`rounded px-2 py-0.5 text-xs font-bold ${ex.sem.bateMeta ? "bg-emerald-500/15 text-emerald-600" : "bg-destructive/10 text-destructive"}`}>{ex.sem.bateMeta ? "Bate ✓" : "Não bate"}</span> : "—"}</TableCell>
                      <TableCell className="text-right font-mono font-bold">{ex ? <>{formatCurrency(ex.sem.valor)}<div className={`text-[11px] font-normal ${ex.sem.label !== ex.atual.label ? "text-destructive" : "text-muted-foreground"}`}>{ex.sem.atingiu ? ex.sem.label : "Sem comissão"}</div></> : "—"}</TableCell>
                    </TableRow>
                  ); })}
                  {rankingByChannel.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={11} className="text-center py-6 text-muted-foreground">Nenhum dado para o período.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </AnimatedCard>
          </TabsContent>

          <TabsContent value="canais" className="space-y-6">
            <AnimatedCard className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-bold mb-4">Performance por Canal</h3>
              <div className="h-[400px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={vendedorByCanalData.rows} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="hsl(var(--border))" />
                    <XAxis type="number" tickFormatter={(val) => `R$${val/1000}k`} tick={{ fontSize: 12 }} />
                    <YAxis dataKey="vendedor" type="category" width={100} tick={{ fontSize: 12 }} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(val: number) => formatCurrency(val)} />
                    {vendedorByCanalData.canais.map((canal, idx) => (
                      <Bar key={canal} dataKey={canal} stackId="a" fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </AnimatedCard>
          </TabsContent>

          <TabsContent value="ai" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <AnimatedCard className="rounded-xl border border-border bg-card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Brain className="w-5 h-5 text-primary" />
                    Análise Geral de Vendas
                  </h3>
                  <Button onClick={handleAiAnalysis} disabled={aiLoading} size="sm" className="gap-2">
                    {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Analisar Período
                  </Button>
                </div>
                <div className="prose prose-sm dark:prose-invert max-w-none h-[400px] overflow-y-auto custom-scrollbar p-2">
                  {aiAnalysis ? (
                    <ReactMarkdown>{aiAnalysis}</ReactMarkdown>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-center">
                      <Brain className="w-12 h-12 mb-3 opacity-20" />
                      <p>Clique em Analisar Período para gerar insights baseados nos dados atuais.</p>
                    </div>
                  )}
                </div>
              </AnimatedCard>

              <AnimatedCard className="rounded-xl border border-border bg-card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Target className="w-5 h-5 text-primary" />
                    Coach de Vendas (Ritmo)
                  </h3>
                  <Button onClick={handleCoachAnalysis} disabled={coachLoading} size="sm" className="gap-2 bg-accent hover:bg-accent/90 text-accent-foreground">
                    {coachLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Analisar Metas
                  </Button>
                </div>
                <div className="prose prose-sm dark:prose-invert max-w-none h-[400px] overflow-y-auto custom-scrollbar p-2">
                  {coachAnalysis ? (
                    <ReactMarkdown>{coachAnalysis}</ReactMarkdown>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-center">
                      <Target className="w-12 h-12 mb-3 opacity-20" />
                      <p>Gere recomendações personalizadas para os vendedores atingirem suas metas.</p>
                    </div>
                  )}
                </div>
              </AnimatedCard>
            </div>
          </TabsContent>
        </Tabs>

        <div className="mt-6">
          <SalesBreakdownsMore data={filtered} />
        </div>
      </AnimatedPage>

      <Dialog open={isTodayModalOpen} onOpenChange={setIsTodayModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-primary" />
              Vendas do Dia: {format(parseISO(todayViewDate), "dd/MM/yyyy")}
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto py-4">
            {todayBreakdown.rows.length === 0 ? (
              <div className="text-center text-muted-foreground py-8">Nenhuma venda faturada neste dia.</div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-foreground">
                  <div className="font-semibold">Notas do dia ligadas ao Magento: {splitHoje.magento.orders} de {splitHoje.total.orders} pedidos ({formatCurrency(splitHoje.magento.value)})</div>
                  <div className="text-foreground/80">Fora do Magento: {splitHoje.outside.orders} pedidos ({formatCurrency(splitHoje.outside.value)}). A ligação é pelo número do pedido da nota, mesmo que o pedido tenha sido criado no Magento em outro dia.</div>
                </div>
                {todayBreakdown.rows.map((row) => (
                  <div key={row.vendedor} className="border border-border rounded-lg p-4 bg-secondary/20">
                    <div className="flex items-center justify-between mb-3 border-b border-border/50 pb-2">
                      <span className="font-bold text-foreground">{row.vendedor}</span>
                      <span className="font-mono font-bold text-primary">{formatCurrency(row.total)}</span>
                    </div>
                    {(() => {
                      const mine = rowsHoje.filter(d => (d.vendedora || "N/A") === row.vendedor);
                      const linked = mine.filter(d => splitHoje.isLinked(d));
                      const lv = linked.reduce((sum, d) => sum + getValor(d), 0);
                      return <div className="mb-2 text-xs font-medium text-foreground/80">Magento: {new Set(linked.map(d => d.numero_pedido)).size} de {new Set(mine.map(d => d.numero_pedido)).size} pedidos ({formatCurrency(lv)})</div>;
                    })()}
                    <div className="space-y-2">
                      {Object.entries(row.setores).map(([setor, valor]) => (
                        <div key={setor} className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-accent/50"></span>
                            {setor}
                          </span>
                          <span className="font-mono">{formatCurrency(valor)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default WarRoomPage;
