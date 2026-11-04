import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { saleValue, statusClass } from "@/lib/salesRules";
import { cn } from "@/lib/utils";
import { useCachedData } from "@/hooks/useCachedData";
import { useSync } from "@/contexts/SyncContext";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useSalesFilter } from "@/hooks/useSalesFilter";
import { Target, Plus, Trash2, Save, Loader2, Search, Copy, Pencil, Check, X, Upload, RefreshCw } from "lucide-react";
import { MetasAiPlan } from "@/components/MetasAiPlan";
import CollectiveGoals from "@/components/CollectiveGoals";
import { toast } from "@/hooks/use-toast";
import { format, startOfMonth, endOfMonth, startOfWeek, addDays } from "date-fns";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { getJsonCache, removeCacheKey, setCacheString, setJsonCache } from "@/lib/persistent-cache";

const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const YEARS = Array.from({ length: new Date().getFullYear() + 4 - 2024 + 1 }, (_, i) => 2024 + i); // 2024 até 4 anos à frente

interface SellerGoal {
  id?: string;
  vendedor: string;
  mes: number;
  ano: number;
  meta_valor: number;
  meta_semanal: number;
  bonus_semanal: number;
  canal: string;
}

interface CommissionRate {
  id?: string;
  vendedor: string;
  canal: string;
  percentual: number;
  pct_start: number;
  pct_media: number;
  pct_top: number;
  pct_bonus: number;
  tier_mode?: "pct" | "valor";
  thr_mode?: "pct" | "valor";
  thr_start?: number;
  thr_media?: number;
  thr_top?: number;
  thr_bonus?: number;
}

export const DEFAULT_THR = { start: 60, media: 80, top: 100, bonus: 101 };

interface SalesOrderMin {
  vendedora: string;
  canal: string;
  data_pedido: string;
  categoria: string;
  valor_sem_frete: number;
  valor_total: number;
  status: string;
}

const MetasPage = () => {
  const { isAdmin } = useAuth();
  const { filterSales, canSeeAll, allowedSellers } = useSalesFilter();
  const { startSync, updateProgress, endSync } = useSync();
  const [goals, setGoals] = useState<SellerGoal[]>([]);
  const [commissions, setCommissions] = useState<CommissionRate[]>([]);
  const [allSalesData, setAllSalesData] = useState<SalesOrderMin[]>([]);
  const [canais, setCanais] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);

  const [vendedorSearch, setVendedorSearch] = useState("");

  const [newVendedor, setNewVendedor] = useState("");
  const [newCanal, setNewCanal] = useState("");
  const [newMetaValor, setNewMetaValor] = useState("");
  const [newMetaSemanal, setNewMetaSemanal] = useState("");
  const [newPctStart, setNewPctStart] = useState("");
  const [newPctMedia, setNewPctMedia] = useState("");
  const [newPctTop, setNewPctTop] = useState("");
  const [newPctBonus, setNewPctBonus] = useState("");
  const [newBonusSemanal, setNewBonusSemanal] = useState("");
  const [newTierMode, setNewTierMode] = useState<"pct" | "valor">("pct");
  const [newThrMode, setNewThrMode] = useState<"pct" | "valor">("pct");
  const [newThrStart, setNewThrStart] = useState(String(DEFAULT_THR.start));
  const [newThrMedia, setNewThrMedia] = useState(String(DEFAULT_THR.media));
  const [newThrTop, setNewThrTop] = useState(String(DEFAULT_THR.top));
  const [newThrBonus, setNewThrBonus] = useState(String(DEFAULT_THR.bonus));

  const [bulkEditing, setBulkEditing] = useState(false);
  const [bulkValues, setBulkValues] = useState<Record<string, { vendedor: string; canal: string; meta_valor: string; meta_semanal: string; bonus_semanal: string; pct_start: string; pct_media: string; pct_top: string; pct_bonus: string; tier_mode: "pct" | "valor"; thr_mode: "pct" | "valor"; thr_start: string; thr_media: string; thr_top: string; thr_bonus: string }>>({});

  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneTargetMonths, setCloneTargetMonths] = useState<string[]>([]);
  const [cloning, setCloning] = useState(false);
  const [monthsWithGoals, setMonthsWithGoals] = useState<Map<string, number>>(new Map());
  const currentCacheKeyRef = useRef<string | null>(null);

  const fetchMetasData = useCallback(async () => {
    const [goalsTestRes, commTestRes] = await Promise.all([
      supabase.from("seller_goals").select("*").eq("mes", selectedMonth).eq("ano", selectedYear).limit(1),
      supabase.from("commission_rates").select("*").limit(1),
    ]);

    if (goalsTestRes.error) throw goalsTestRes.error;
    if (commTestRes.error) throw commTestRes.error;

    const allRows: SalesOrderMin[] = [];
    let from = 0;
    let bc = 0;
    while (true) {
      const { data, error } = await supabase
        .from("sales_orders")
        .select("vendedora, canal, data_pedido, categoria, valor_sem_frete, valor_total, status")
        .range(from, from + 999);
      if (error) throw error;
      if (!data || data.length === 0) break;
      allRows.push(...(data as SalesOrderMin[]));
      from += 1000;
      bc++;
      if (typeof updateProgress === "function") updateProgress(Math.min(80, bc * 20), allRows.length);
      if (data.length < 1000) break;
    }
    
    const [goalsRes, commRes, catsRes] = await Promise.all([
      supabase.from("seller_goals").select("*").eq("mes", selectedMonth).eq("ano", selectedYear),
      supabase.from("commission_rates").select("*"),
      supabase.from("seller_categories").select("name"),
    ]);

    const salesCanais = [...new Set(allRows.map(d => d.categoria).filter(Boolean))];
    const dbCanais = (catsRes.data || []).map(c => c.name);
    const nextCanais = [...new Set([...salesCanais, ...dbCanais])].sort();

    return {
      allSalesData: allRows,
      canais: nextCanais,
      goals: (goalsRes.data as SellerGoal[]) || [],
      commissions: (commRes.data as CommissionRate[]) || [],
    };
  }, [selectedMonth, selectedYear]);

  const { data: cachedMetas, refresh: forceRefresh, refreshing } = useCachedData<{
    allSalesData: SalesOrderMin[];
    canais: string[];
    goals: SellerGoal[];
    commissions: CommissionRate[];
  }>(
    `metas_v5_${selectedYear}_${selectedMonth}`,
    fetchMetasData,
    {
      onSuccess: (data) => {
        const allowed = new Set((allowedSellers ?? []).map(s => s.trim().toLowerCase()));
        setAllSalesData(filterSales(data.allSalesData));
        setCanais(data.canais);
        setGoals(canSeeAll ? data.goals : data.goals.filter(g => allowed.has((g.vendedor || "").trim().toLowerCase())));
        setCommissions(canSeeAll ? data.commissions : data.commissions.filter(c => allowed.has((c.vendedor || "").trim().toLowerCase())));
      }
    }
  );

  useEffect(() => {
    if (cachedMetas) {
      const allowed = new Set((allowedSellers ?? []).map(s => s.trim().toLowerCase()));
      setAllSalesData(filterSales(cachedMetas.allSalesData));
      setCanais(cachedMetas.canais);
      setGoals(canSeeAll ? cachedMetas.goals : cachedMetas.goals.filter(g => allowed.has((g.vendedor || "").trim().toLowerCase())));
      setCommissions(canSeeAll ? cachedMetas.commissions : cachedMetas.commissions.filter(c => allowed.has((c.vendedor || "").trim().toLowerCase())));
    }
  }, [cachedMetas, canSeeAll, allowedSellers, filterSales]);

  // Quais meses já têm metas cadastradas (referência rápida para o operador)
  useEffect(() => {
    let cancel = false;
    supabase
      .from("seller_goals")
      .select("ano, mes")
      .then(({ data }) => {
        if (cancel || !data) return;
        const counts = new Map<string, number>();
        (data as Array<{ ano: number; mes: number }>).forEach(r => {
          const k = `${r.ano}-${r.mes}`;
          counts.set(k, (counts.get(k) || 0) + 1);
        });
        setMonthsWithGoals(counts);
      });
    return () => { cancel = true; };
  }, [goals, cachedMetas]);

  const mesesComMetas = useMemo(() => {
    return Array.from(monthsWithGoals.entries())
      .map(([k, count]) => {
        const [ano, mes] = k.split("-").map(Number);
        return { ano, mes, count };
      })
      .filter(m => m.ano === selectedYear)
      .sort((a, b) => a.mes - b.mes);
  }, [monthsWithGoals, selectedYear]);


  const loadData = useCallback(async (force = false) => {
    if (force) forceRefresh();
  }, [forceRefresh]);

  const backgroundRefreshMetas = useCallback(async () => {
    startSync("Atualizando metas");
    try {
      const allRows: SalesOrderMin[] = [];
      let from = 0;
      let bc = 0;
      while (true) {
        const { data, error } = await supabase.from("sales_orders").select("vendedora, canal, data_pedido, categoria, valor_sem_frete, valor_total, status").range(from, from + 999);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...(data as SalesOrderMin[]));
        from += 1000;
        bc++;
        updateProgress(Math.min(80, bc * 20), allRows.length);
        if (data.length < 1000) break;
      }
      
      const [goalsRes, commRes, catsRes] = await Promise.all([
        supabase.from("seller_goals").select("*").eq("mes", selectedMonth).eq("ano", selectedYear),
        supabase.from("commission_rates").select("*"),
        supabase.from("seller_categories").select("name"),
      ]);

      const salesCanais = [...new Set(allRows.map(d => d.categoria).filter(Boolean))];
      const dbCanais = (catsRes.data || []).map(c => c.name);
      const nextCanais = [...new Set([...salesCanais, ...dbCanais])].sort();

      const allowed = new Set((allowedSellers ?? []).map(s => s.trim().toLowerCase()));
      const allGoals = (goalsRes.data as SellerGoal[]) || [];
      const allComm = (commRes.data as CommissionRate[]) || [];
      setAllSalesData(filterSales(allRows));
      setCanais(nextCanais);
      setGoals(canSeeAll ? allGoals : allGoals.filter(g => allowed.has((g.vendedor || "").trim().toLowerCase())));
      setCommissions(canSeeAll ? allComm : allComm.filter(c => allowed.has((c.vendedor || "").trim().toLowerCase())));
    } finally {
      endSync();
    }
  }, [selectedMonth, selectedYear, startSync, updateProgress, endSync, canSeeAll, allowedSellers, filterSales]);

  const isLoadingRef = useRef(false);

  useEffect(() => {
    if (!selectedMonth || !selectedYear) return;
    if (isLoadingRef.current) return;

    isLoadingRef.current = true;
    currentCacheKeyRef.current = null;

    const timeout = setTimeout(() => {
      void loadData(true).finally(() => {
        isLoadingRef.current = false;
      });
    }, 100);

    return () => {
      clearTimeout(timeout);
      isLoadingRef.current = false;
    };
  }, [selectedMonth, selectedYear, loadData]);

  const vendedoresDoMes = useMemo(() => {
    const start = format(startOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const end = format(endOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const filtered = allSalesData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < start || date > end) return false;
      if (d.categoria === "Interna") return false;
      return true;
    });
    return [...new Set(filtered.map(d => d.vendedora).filter(Boolean))].sort();
  }, [allSalesData, selectedMonth, selectedYear]);

  const allVendedores = useMemo(() =>
    [...new Set([...allSalesData.map(d => d.vendedora), ...goals.map(g => g.vendedor)].filter(Boolean))].sort(),
  [allSalesData, goals]);

  const filteredVendedores = useMemo(() => {
    if (!vendedorSearch) return allVendedores;
    const q = vendedorSearch.toLowerCase();
    return allVendedores.filter(v => v.toLowerCase().includes(q));
  }, [allVendedores, vendedorSearch]);

  const goalRealized = useMemo(() => {
    const start = format(startOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const end = format(endOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const monthSales = allSalesData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < start || date > end) return false;
      if (d.categoria === "Interna") return false;
      return statusClass(d) === "faturada" || statusClass(d) === "cancelada" || statusClass(d) === "devolvida";
    });
    const map: Record<string, { total: number; cancellations: number }> = {};
    goals.forEach(g => {
      const key = `${g.vendedor}__${g.canal}`;
      const vendSales = monthSales.filter(s => s.vendedora === g.vendedor);
      const canalSales = g.canal ? vendSales.filter(s => s.categoria === g.canal) : vendSales;
      
      const pos = canalSales.filter(s => statusClass(s) === "faturada").reduce((s, d) => s + saleValue(d), 0);
      const neg = canalSales.filter(s => statusClass(s) === "cancelada" || statusClass(s) === "devolvida").reduce((s, d) => s + saleValue(d), 0);
      
      map[key] = { total: pos - neg, cancellations: neg };
    });
    return map;
  }, [allSalesData, goals, selectedYear, selectedMonth]);

  const { realizadoPorVendedor, realizadoPorVendedorCanal } = useMemo(() => {
    const start = format(startOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const end = format(endOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const byVend: Record<string, number> = {};
    const byVendCanal: Record<string, number> = {};
    allSalesData.forEach(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < start || date > end) return;
      if (statusClass(d) !== "faturada") return;
      if (d.categoria === "Interna") return;
      if (!d.vendedora) return;
      const val = saleValue(d);
      byVend[d.vendedora] = (byVend[d.vendedora] || 0) + val;
      if (d.categoria) {
        const k = `${d.vendedora}__${d.categoria}`;
        byVendCanal[k] = (byVendCanal[k] || 0) + val;
      }
    });
    return { realizadoPorVendedor: byVend, realizadoPorVendedorCanal: byVendCanal };
  }, [allSalesData, selectedYear, selectedMonth]);

  const weeklyRealized = useMemo(() => {
    const today = new Date();
    const weekStart = startOfWeek(today, { weekStartsOn: 1 });
    const weekEnd = addDays(weekStart, 5);
    const monthStart = startOfMonth(new Date(selectedYear, selectedMonth - 1));
    const monthEnd = endOfMonth(monthStart);
    const clampedStart = weekStart < monthStart ? monthStart : weekStart;
    const clampedEnd = weekEnd > monthEnd ? monthEnd : weekEnd;
    const wStart = format(clampedStart, "yyyy-MM-dd");
    const wEnd = format(clampedEnd, "yyyy-MM-dd");
    if (clampedStart > clampedEnd) {
      const emptyMap: Record<string, number> = {};
      goals.forEach(g => { emptyMap[`${g.vendedor}__${g.canal}`] = 0; });
      return emptyMap;
    }
    const weekSales = allSalesData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < wStart || date > wEnd) return false;
      if (d.categoria === "Interna") return false;
      return statusClass(d) === "faturada" || statusClass(d) === "cancelada" || statusClass(d) === "devolvida";
    });
    const map: Record<string, number> = {};
    goals.forEach(g => {
      const key = `${g.vendedor}__${g.canal}`;
      const vendSales = weekSales.filter(s => s.vendedora === g.vendedor);
      const canalSales = g.canal ? vendSales.filter(s => s.categoria === g.canal) : vendSales;
      
      const pos = canalSales.filter(s => statusClass(s) === "faturada").reduce((s, d) => s + saleValue(d), 0);
      const neg = canalSales.filter(s => statusClass(s) === "cancelada" || statusClass(s) === "devolvida").reduce((s, d) => s + saleValue(d), 0);
      
      map[key] = pos - neg;
    });
    return map;
  }, [allSalesData, goals, selectedYear, selectedMonth]);

  const unifiedData = useMemo(() => {
    return goals.map(g => {
      const comm = commissions.find(c => c.vendedor === g.vendedor && (c.canal === g.canal || (!c.canal && !g.canal)));
      const key = `${g.vendedor}__${g.canal}`;
      const metrics = goalRealized[key] || { total: 0, cancellations: 0 };
      const realizado = metrics.total;
      const cancelados = metrics.cancellations;
      const weekReal = weeklyRealized[key] || 0;
      const pct = g.meta_valor > 0 ? Math.round((realizado / g.meta_valor) * 100) : 0;
      
      const weekMeta = g.meta_semanal > 0 ? g.meta_semanal : (g.meta_valor / 4);
      const weekPct = weekMeta > 0 ? Math.round((weekReal / weekMeta) * 100) : 0;
      const weekFalta = Math.max(0, weekMeta - weekReal);

      return { goal: g, comm: comm || null, realizado, cancelados, weekReal, pct, weekPct, weekMeta, weekFalta };
    });
  }, [goals, commissions, goalRealized, weeklyRealized]);

  const addEntry = async () => {
    if (!isAdmin) return;
    if (!newVendedor) return;
    setSaving(true);
    try {
      if (parseFloat(newMetaValor) > 0 || parseFloat(newMetaSemanal) > 0) {
        const { error } = await supabase.from("seller_goals").upsert({
          vendedor: newVendedor, mes: selectedMonth, ano: selectedYear,
          meta_valor: parseFloat(newMetaValor) || 0, canal: newCanal || "",
          meta_semanal: parseFloat(newMetaSemanal) || 0,
          bonus_semanal: parseFloat(newBonusSemanal) || 0,
        }, { onConflict: "vendedor,mes,ano,canal" });
        if (error) throw error;
      }
      const hasComm = parseFloat(newPctStart) > 0 || parseFloat(newPctMedia) > 0 || parseFloat(newPctTop) > 0 || parseFloat(newPctBonus) > 0;
      const thrChanged = newThrMode === "valor"
        || parseFloat(newThrStart) !== DEFAULT_THR.start || parseFloat(newThrMedia) !== DEFAULT_THR.media
        || parseFloat(newThrTop) !== DEFAULT_THR.top || parseFloat(newThrBonus) !== DEFAULT_THR.bonus;
      if (hasComm || thrChanged) {
        const { error } = await (supabase as any).from("commission_rates").upsert({
          vendedor: newVendedor, canal: newCanal || "",
          percentual: Math.max(parseFloat(newPctStart) || 0, parseFloat(newPctMedia) || 0, parseFloat(newPctTop) || 0, parseFloat(newPctBonus) || 0),
          pct_start: parseFloat(newPctStart) || 0,
          pct_media: parseFloat(newPctMedia) || 0,
          pct_top: parseFloat(newPctTop) || 0,
          pct_bonus: parseFloat(newPctBonus) || 0,
          tier_mode: newTierMode,
          thr_mode: newThrMode,
          thr_start: parseFloat(newThrStart) || 0,
          thr_media: parseFloat(newThrMedia) || 0,
          thr_top: parseFloat(newThrTop) || 0,
          thr_bonus: parseFloat(newThrBonus) || 0,
        }, { onConflict: "vendedor,canal" });

        if (error) throw error;
      }
      toast({ title: "Dados salvos com sucesso" });
      setNewVendedor(""); setNewCanal(""); setNewMetaValor(""); setNewMetaSemanal(""); setNewBonusSemanal("");
      setNewPctStart(""); setNewPctMedia(""); setNewPctTop(""); setNewPctBonus("");
      loadData(true);
    } catch (err: any) {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  const startBulkEdit = () => {
    const vals: Record<string, { vendedor: string; canal: string; meta_valor: string; meta_semanal: string; bonus_semanal: string; pct_start: string; pct_media: string; pct_top: string; pct_bonus: string; tier_mode: "pct" | "valor"; thr_mode: "pct" | "valor"; thr_start: string; thr_media: string; thr_top: string; thr_bonus: string }> = {};
    unifiedData.forEach(({ goal: g, comm }) => {
      if (g.id) {
        vals[g.id] = {
          vendedor: g.vendedor, canal: g.canal || "",
          meta_valor: String(g.meta_valor), meta_semanal: String(g.meta_semanal || 0),
          bonus_semanal: String(g.bonus_semanal || 0),
          pct_start: String(comm?.pct_start || 0), pct_media: String(comm?.pct_media || 0),
          pct_top: String(comm?.pct_top || 0), pct_bonus: String(comm?.pct_bonus || 0),
          tier_mode: (comm?.tier_mode === "valor" ? "valor" : "pct"),
          thr_mode: (comm?.thr_mode === "valor" ? "valor" : "pct"),
          thr_start: String(comm?.thr_start ?? DEFAULT_THR.start),
          thr_media: String(comm?.thr_media ?? DEFAULT_THR.media),
          thr_top: String(comm?.thr_top ?? DEFAULT_THR.top),
          thr_bonus: String(comm?.thr_bonus ?? DEFAULT_THR.bonus),
        };
      }
    });
    setBulkValues(vals);
    setBulkEditing(true);
  };

  const saveBulkEdit = async () => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      for (const { goal: g, comm } of unifiedData) {
        if (!g.id || !bulkValues[g.id]) continue;
        const ev = bulkValues[g.id];

        const newMetaValor = parseFloat(ev.meta_valor) || 0;
        const newMetaSemanal = parseFloat(ev.meta_semanal) || 0;
        const newBonusSemanal = parseFloat(ev.bonus_semanal) || 0;
        const newCanalVal = ev.canal || "";
        const goalChanged = newMetaValor !== g.meta_valor || newMetaSemanal !== (g.meta_semanal || 0) || newBonusSemanal !== (g.bonus_semanal || 0) || newCanalVal !== (g.canal || "");

        if (goalChanged) {
          await supabase.from("seller_goals").update({
            meta_valor: newMetaValor,
            meta_semanal: newMetaSemanal,
            bonus_semanal: newBonusSemanal,
            canal: newCanalVal,
          }).eq("id", g.id);
        }

        const newPctStart = parseFloat(ev.pct_start) || 0;
        const newPctMedia = parseFloat(ev.pct_media) || 0;
        const newPctTop = parseFloat(ev.pct_top) || 0;
        const newPctBonus = parseFloat(ev.pct_bonus) || 0;

        const newTierModeRow = ev.tier_mode === "valor" ? "valor" : "pct";
        const newThrModeRow = ev.thr_mode === "valor" ? "valor" : "pct";
        const nThrStart = parseFloat(ev.thr_start) || 0;
        const nThrMedia = parseFloat(ev.thr_media) || 0;
        const nThrTop = parseFloat(ev.thr_top) || 0;
        const nThrBonus = parseFloat(ev.thr_bonus) || 0;
        const thrRowChanged = comm
          ? (nThrStart !== (comm.thr_start ?? DEFAULT_THR.start) || nThrMedia !== (comm.thr_media ?? DEFAULT_THR.media)
             || nThrTop !== (comm.thr_top ?? DEFAULT_THR.top) || nThrBonus !== (comm.thr_bonus ?? DEFAULT_THR.bonus)
             || newThrModeRow !== (comm.thr_mode || "pct"))
          : (newThrModeRow === "valor" || nThrStart !== DEFAULT_THR.start || nThrMedia !== DEFAULT_THR.media || nThrTop !== DEFAULT_THR.top || nThrBonus !== DEFAULT_THR.bonus);
        const commChanged = (comm
          ? (newPctStart !== (comm.pct_start || 0) || newPctMedia !== (comm.pct_media || 0) || newPctTop !== (comm.pct_top || 0) || newPctBonus !== (comm.pct_bonus || 0) || newTierModeRow !== (comm.tier_mode || "pct"))
          : (newPctStart > 0 || newPctMedia > 0 || newPctTop > 0 || newPctBonus > 0)) || thrRowChanged;

        const thrPayload = {
          thr_mode: newThrModeRow,
          thr_start: nThrStart,
          thr_media: nThrMedia,
          thr_top: nThrTop,
          thr_bonus: nThrBonus,
        };

        if (commChanged) {
          if (comm?.id) {
            await (supabase as any).from("commission_rates").update({
              pct_start: newPctStart,
              pct_media: newPctMedia,
              pct_top: newPctTop,
              pct_bonus: newPctBonus,
              tier_mode: newTierModeRow,
              percentual: Math.max(newPctStart, newPctMedia, newPctTop, newPctBonus),
              ...thrPayload,
            }).eq("id", comm.id);
          } else {
            await (supabase as any).from("commission_rates").upsert({
              vendedor: g.vendedor, canal: g.canal || "",
              percentual: Math.max(newPctStart, newPctMedia, newPctTop, newPctBonus),
              pct_start: newPctStart,
              pct_media: newPctMedia,
              pct_top: newPctTop,
              pct_bonus: newPctBonus,
              tier_mode: newTierModeRow,
              ...thrPayload,
            }, { onConflict: "vendedor,canal" });
          }
        }

      }
      toast({ title: "Metas salvas apenas para " + MONTHS[selectedMonth - 1] + " " + selectedYear });
      setBulkEditing(false);
      loadData(true);
    } catch (err: any) {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  const deleteEntry = async (g: SellerGoal) => {
    if (!isAdmin) return;
    if (g.id) await supabase.from("seller_goals").delete().eq("id", g.id);
    loadData(true);
  };

  const handleClone = async () => {
    if (!isAdmin) return;
    if (cloneTargetMonths.length === 0) return;
    setCloning(true);
    try {
      let goalCount = 0;
      let commCount = 0;

      for (const target of cloneTargetMonths) {
        const [tYear, tMonth] = target.split("-").map(Number);
        
        removeCacheKey(`metas_cache_v1_${tYear}_${tMonth}`);
        removeCacheKey(`metas_cache_v1_ts_${tYear}_${tMonth}`);

        for (const g of goals) {
          await supabase.from("seller_goals").upsert({
            vendedor: g.vendedor, mes: tMonth, ano: tYear,
            meta_valor: g.meta_valor, meta_semanal: g.meta_semanal, bonus_semanal: g.bonus_semanal, canal: g.canal || "",
          }, { onConflict: "vendedor,mes,ano,canal" });
          goalCount++;
        }

        for (const c of commissions) {
          await supabase.from("commission_rates").upsert({
            vendedor: c.vendedor, canal: c.canal || "",
            percentual: c.percentual,
            pct_start: c.pct_start, pct_media: c.pct_media,
            pct_top: c.pct_top, pct_bonus: c.pct_bonus,
            tier_mode: c.tier_mode || "pct",
            thr_mode: c.thr_mode || "pct",
            thr_start: c.thr_start ?? DEFAULT_THR.start,
            thr_media: c.thr_media ?? DEFAULT_THR.media,
            thr_top: c.thr_top ?? DEFAULT_THR.top,
            thr_bonus: c.thr_bonus ?? DEFAULT_THR.bonus,
          }, { onConflict: "vendedor,canal" });
          commCount++;
        }
      }

      toast({ title: `Clonado com sucesso`, description: `${goalCount} metas e ${commCount} comissões para ${cloneTargetMonths.length} mês(es)` });
      setCloneOpen(false);
      setCloneTargetMonths([]);
      loadData(true);
    } catch (err: any) {
      toast({ title: "Erro ao clonar", description: err.message, variant: "destructive" });
    } finally { setCloning(false); }
  };

  const toggleCloneMonth = (key: string) => {
    setCloneTargetMonths(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  };

  const handleImportGoals = async (e: any) => {
    if (!isAdmin) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setSaving(true);
    try {
      const text = await file.text();
      const rows = text.split("\n").map((r: string) => r.split(","));
      const headers = rows[0].map((h: string) => h.trim().toLowerCase());
      
      const formattedGoals = rows.slice(1).map((r: string[]) => {
        const obj: any = {};
        headers.forEach((h: string, i: number) => { obj[h] = r[i]?.trim(); });
        return {
          vendedor: obj.vendedor || obj.Vendedor,
          mes: Number(obj.mes || obj.Mes || obj.Mês) || selectedMonth,
          ano: Number(obj.ano || obj.Ano) || selectedYear,
          canal: obj.canal || obj.Canal || "",
          meta_valor: Number(obj.meta_valor || obj.Meta || obj['Meta Valor'] || obj.meta) || 0,
          meta_semanal: Number(obj.meta_semanal || obj['Meta Semanal'] || obj.semanal) || 0,
          bonus_semanal: Number(obj.bonus_semanal || obj['Bônus Semanal'] || obj.bonus) || 0,
        };
      }).filter((g: any) => g.vendedor);

      if (formattedGoals.length === 0) throw new Error("Nenhuma meta válida encontrada no CSV. Verifique se há a coluna 'vendedor'.");

      const { error } = await supabase.from("seller_goals").upsert(formattedGoals, { onConflict: "vendedor,mes,ano,canal" });
      if (error) throw error;

      toast({ title: "Sucesso", description: `${formattedGoals.length} metas importadas!` });
      loadData(true);
    } catch (err: any) {
      toast({ title: "Erro na importação", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
      if (e.target) e.target.value = '';
    }
  };

  const fmt = (val: number) => `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const thrOf = (comm: CommissionRate | null, key: "start" | "media" | "top" | "bonus") => {
    const raw = comm ? (comm as any)[`thr_${key}`] : undefined;
    const num = raw == null ? NaN : Number(raw);
    return Number.isFinite(num) && num > 0 ? num : DEFAULT_THR[key];
  };

  const reachedTier = (comm: CommissionRate, key: "start" | "media" | "top" | "bonus", pct: number, realizado: number) => {
    const level = thrOf(comm, key);
    if (level <= 0) return false;
    return (comm.thr_mode === "valor") ? realizado >= level : pct >= level;
  };

  const getTierColor = (pct: number, comm: CommissionRate | null, realizado = 0) => {
    if (!comm) return "text-muted-foreground";
    if (comm.pct_bonus > 0 && reachedTier(comm, "bonus", pct, realizado)) return "text-purple-500";
    if (comm.pct_top > 0 && reachedTier(comm, "top", pct, realizado)) return "text-accent";
    if (comm.pct_media > 0 && reachedTier(comm, "media", pct, realizado)) return "text-primary";
    if (comm.pct_start > 0 && reachedTier(comm, "start", pct, realizado)) return "text-yellow-500";
    return "text-destructive";
  };

  const getTierLabel = (pct: number, comm: CommissionRate | null, realizado = 0) => {
    if (!comm) return "—";
    if (comm.pct_bonus > 0 && reachedTier(comm, "bonus", pct, realizado)) return "🚀 Bônus";
    if (comm.pct_top > 0 && reachedTier(comm, "top", pct, realizado)) return "🏆 Top";
    if (comm.pct_media > 0 && reachedTier(comm, "media", pct, realizado)) return "⚡ Média";
    if (comm.pct_start > 0 && reachedTier(comm, "start", pct, realizado)) return "🔥 Start";
    return "🏃 Abaixo";
  };

  const fmtTier = (val: number | undefined, comm: CommissionRate | null) => {
    if (!val) return "—";
    return comm?.tier_mode === "valor" ? fmt(val) : `${val}%`;
  };

  const thrSummary = (comm: CommissionRate | null) => {
    const vals = (["start", "media", "top", "bonus"] as const).map(k => thrOf(comm, k));
    return comm?.thr_mode === "valor"
      ? vals.map(v => v.toLocaleString("pt-BR")).join(" / ") + " R$"
      : vals.join(" / ") + "%";
  };

  const rankingYear = selectedYear;
  const rankingMonth = selectedMonth - 1;
  const rankingDateFromStr = format(startOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
  const rankingDateToStr = format(endOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");

  const rankingVendasFiltered = useMemo(() => {
    const result = allSalesData.filter((d) => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < rankingDateFromStr || date > rankingDateToStr) return false;
      if (d.categoria === "Interna") return false;
      return statusClass(d) === "faturada";
    });
    return result;
  }, [allSalesData, rankingDateFromStr, rankingDateToStr]);

  const filteredRankingGoals = goals;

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
          .filter((sale) => statusClass(sale) === "faturada")
          .reduce((sum, sale) => sum + (sale.valor_sem_frete || 0), 0);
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
        const weekReal = weekSales.reduce((sum, sale) => sum + (sale.valor_sem_frete || 0), 0);
        const weekMeta = goal.meta_semanal || 0;
        const weekPct = weekMeta > 0 ? Math.round((weekReal / weekMeta) * 100) : 0;

        const commissionMatch = commissions.find(
          (comm) =>
            comm.vendedor === goal.vendedor &&
            (comm.canal || "").trim().toLowerCase() === normalizedCanal,
        );
        const defaultCommission = commissions.find(
          (comm) => comm.vendedor === goal.vendedor && !(comm.canal || "").trim()
        );
        const comm = commissionMatch || defaultCommission || null;

        return {
          vendedor: goal.vendedor,
          canal: goal.canal || "Geral",
          meta: meta,
          faturado: faturado,
          realizado: realizado,
          pct: pct,
          falta: falta,
          mediadiaria: Math.round(dailyAvg),
          projecao: Math.round(projected),
          diasRestantes: Math.max(0, totalDays - daysElapsed),
          vaiBater: willHit,
          weekReal: weekReal,
          weekPct: weekPct,
          comm: comm
        };
      })
      .sort((a, b) => b.pct - a.pct);
  }, [filteredRankingGoals, rankingVendasFiltered, commissions, rankingYear, rankingMonth]);

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
          <DashboardHeader title="Metas & Comissões" subtitle="Gerencie metas e comissões unificadas por vendedor e canal" />

          <div className="space-y-6">
            <AnimatedCard delay={0.03} hover={false} className="rounded-xl border border-border bg-card p-6">
              <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-end gap-3 sm:gap-4">
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Ano</label>
                  <select value={selectedYear} onChange={e => setSelectedYear(Number(e.target.value))}
                    className="px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground">
                    {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-mono text-muted-foreground uppercase block mb-1.5">Mês de Referência</label>
                  <select value={selectedMonth} onChange={e => setSelectedMonth(Number(e.target.value))}
                    className="px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground">
                    {MONTHS.map((m, i) => {
                      const count = monthsWithGoals.get(`${selectedYear}-${i + 1}`) || 0;
                      return (
                        <option key={i} value={i + 1}>
                          {m}{count > 0 ? ` (${count} meta${count > 1 ? "s" : ""})` : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="text-sm font-mono text-muted-foreground bg-secondary/50 px-4 py-2.5 rounded-lg border border-border">
                  <span className="text-primary font-bold">{vendedoresDoMes.length}</span> vendedor(es) com vendas
                </div>
                <div className="text-sm font-mono text-muted-foreground bg-secondary/50 px-4 py-2.5 rounded-lg border border-border col-span-full">
                  {mesesComMetas.length === 0 ? (
                    <span className="opacity-70">Nenhum mês com metas cadastradas em {selectedYear}.</span>
                  ) : (
                    <>
                      <span className="uppercase text-[10px] tracking-wider block mb-1">Meses com metas em {selectedYear}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {mesesComMetas.map(m => (
                          <button
                            key={m.mes}
                            onClick={() => setSelectedMonth(m.mes)}
                            title={`${MONTHS[m.mes - 1]}/${selectedYear}: ${m.count} meta(s)`}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                              m.mes === selectedMonth
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-primary/10 text-primary border-primary/30 hover:bg-primary/20"
                            }`}
                          >
                            {MONTHS[m.mes - 1].slice(0, 3)}/{selectedYear}
                            <span className="ml-1 opacity-70">{m.count}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex gap-2">
                    <Button variant="outline" className="gap-2 font-mono text-sm" onClick={() => loadData(true)} disabled={refreshing || saving}>
                      <RefreshCw className={cn("w-4 h-4", refreshing && "animate-spin")} /> Atualizar
                    </Button>
                    <Dialog open={cloneOpen} onOpenChange={setCloneOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" className="gap-2 font-mono text-sm">
                          <Copy className="w-4 h-4" /> Clonar para outros meses
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                        <DialogHeader>
                          <DialogTitle className="font-mono">Clonar Metas & Comissões</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4">
                          <p className="text-sm text-muted-foreground font-mono">
                            Copiar <span className="text-primary font-bold">{goals.length}</span> metas e <span className="text-primary font-bold">{commissions.length}</span> comissões de <span className="font-bold text-foreground">{MONTHS[selectedMonth - 1]} {selectedYear}</span> para:
                          </p>

                          {YEARS.map(year => (
                            <div key={year}>
                              <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">{year}</span>
                              <div className="grid grid-cols-4 gap-2 mt-1">
                                {MONTHS.map((m, mi) => {
                                  const key = `${year}-${mi + 1}`;
                                  const isCurrent = year === selectedYear && mi + 1 === selectedMonth;
                                  const isSelected = cloneTargetMonths.includes(key);
                                  return (
                                    <button
                                      key={key}
                                      disabled={isCurrent}
                                      onClick={() => toggleCloneMonth(key)}
                                      className={`px-2 py-2 rounded-lg text-xs font-mono transition-colors border ${
                                        isCurrent
                                          ? "bg-muted text-muted-foreground border-border cursor-not-allowed"
                                          : isSelected
                                            ? "bg-primary text-primary-foreground border-primary"
                                            : "bg-secondary text-foreground border-border hover:bg-secondary/80"
                                      }`}
                                    >
                                      {m.slice(0, 3)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}

                          <div className="flex justify-between items-center pt-2">
                            <span className="text-sm font-mono text-muted-foreground">
                              {cloneTargetMonths.length} mês(es) selecionado(s)
                            </span>
                            <Button onClick={handleClone} disabled={cloning || cloneTargetMonths.length === 0} className="gap-2 font-mono">
                              {cloning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}
                              Clonar
                            </Button>
                          </div>
                        </div>
                      </DialogContent>
                    </Dialog>
                    <div className="relative">
                      <input type="file" id="import-goals" accept=".csv" className="hidden" onChange={handleImportGoals} disabled={saving} />
                      <Button variant="outline" className="gap-2 font-mono text-sm" onClick={() => document.getElementById('import-goals')?.click()} disabled={saving}>
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                        Importar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </AnimatedCard>

            <>
              {isAdmin && (
                <AnimatedCard delay={0.08} hover={false} className="rounded-xl border border-border bg-card p-6">
                  <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                    <Plus className="w-4 h-4 text-primary" /> Adicionar Meta & Comissão
                  </h3>
                  <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-end gap-3">
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">Vendedor</label>
                      <div className="relative mb-1.5">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <input type="text" value={vendedorSearch} onChange={e => setVendedorSearch(e.target.value)}
                          placeholder="Pesquisar..."
                          className="pl-10 pr-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-full min-w-[200px]" />
                      </div>
                      <select value={newVendedor} onChange={e => setNewVendedor(e.target.value)}
                        className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground min-w-[200px] w-full" size={Math.min(filteredVendedores.length + 1, 6)}>
                        <option value="">Selecione...</option>
                        {filteredVendedores.map(v => <option key={v} value={v}>{v}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">Canal</label>
                      <select value={newCanal} onChange={e => setNewCanal(e.target.value)}
                        className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground min-w-[140px]">
                        <option value="">Todos</option>
                        {canais.filter(c => c !== "Interna").map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">Meta Mensal</label>
                      <input type="number" value={newMetaValor} onChange={e => setNewMetaValor(e.target.value)}
                        placeholder="R$" className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[130px]" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">Bônus Sem.</label>
                      <input type="number" value={newBonusSemanal} onChange={e => setNewBonusSemanal(e.target.value)}
                        placeholder="R$100" className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[100px]" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">Meta Semanal</label>
                      <input type="number" value={newMetaSemanal} onChange={e => setNewMetaSemanal(e.target.value)}
                        placeholder="R$" className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[130px]" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">Formato das Faixas</label>
                      <select value={newTierMode} onChange={e => setNewTierMode(e.target.value as "pct" | "valor")}
                        className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground min-w-[130px]">
                        <option value="pct">% da meta</option>
                        <option value="valor">Valor (R$)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">{newTierMode === "pct" ? "% Start" : "R$ Start"}</label>
                      <input type="number" step="0.01" value={newPctStart} onChange={e => setNewPctStart(e.target.value)}
                        placeholder={newTierMode === "pct" ? "60" : "100000"} className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[110px]" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">{newTierMode === "pct" ? "% Média" : "R$ Média"}</label>
                      <input type="number" step="0.01" value={newPctMedia} onChange={e => setNewPctMedia(e.target.value)}
                        placeholder={newTierMode === "pct" ? "80" : "150000"} className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[110px]" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">{newTierMode === "pct" ? "% Top" : "R$ Top"}</label>
                      <input type="number" step="0.01" value={newPctTop} onChange={e => setNewPctTop(e.target.value)}
                        placeholder={newTierMode === "pct" ? "100" : "200000"} className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[110px]" />
                    </div>
                    <div>
                      <label className="text-xs font-mono text-muted-foreground block mb-1.5">{newTierMode === "pct" ? "% Bônus" : "R$ Bônus"}</label>
                      <input type="number" step="0.01" value={newPctBonus} onChange={e => setNewPctBonus(e.target.value)}
                        placeholder={newTierMode === "pct" ? ">100" : "250000"} className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[110px]" />
                    </div>

                    <button onClick={addEntry} disabled={saving}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-mono hover:bg-primary/90 disabled:opacity-50">
                      <Save className="w-4 h-4" /> Salvar
                    </button>
                  </div>

                  <div className="mt-5 pt-4 border-t border-border/60">
                    <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-3">
                      Níveis de atingimento da meta
                      <span className="ml-2 normal-case tracking-normal text-[11px] text-muted-foreground/70">
                        (padrão atual: Start 60% · Média 80% · Top 100% · Bônus acima de 100%)
                      </span>
                    </p>
                    <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-end gap-3">
                      <div>
                        <label className="text-xs font-mono text-muted-foreground block mb-1.5">Formato dos níveis</label>
                        <select value={newThrMode} onChange={e => setNewThrMode(e.target.value as "pct" | "valor")}
                          className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground min-w-[150px]">
                          <option value="pct">% da meta</option>
                          <option value="valor">Valor (R$)</option>
                        </select>
                      </div>
                      {[
                        { label: "Start", val: newThrStart, set: setNewThrStart, ph: newThrMode === "pct" ? "60" : "100000" },
                        { label: "Média", val: newThrMedia, set: setNewThrMedia, ph: newThrMode === "pct" ? "80" : "150000" },
                        { label: "Top", val: newThrTop, set: setNewThrTop, ph: newThrMode === "pct" ? "100" : "200000" },
                        { label: "Bônus", val: newThrBonus, set: setNewThrBonus, ph: newThrMode === "pct" ? "101" : "250000" },
                      ].map(f => (
                        <div key={f.label}>
                          <label className="text-xs font-mono text-muted-foreground block mb-1.5">
                            {newThrMode === "pct" ? "%" : "R$"} p/ {f.label}
                          </label>
                          <input type="number" step="0.01" value={f.val} onChange={e => f.set(e.target.value)} placeholder={f.ph}
                            className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[120px]" />
                        </div>
                      ))}
                    </div>
                  </div>
                </AnimatedCard>
              )}

              <AnimatedCard delay={0.12} hover={false} className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-5 flex items-center gap-2">
                  <Target className="w-4 h-4 text-primary" /> Metas & Comissões — {MONTHS[selectedMonth - 1]} {selectedYear}
                  {isAdmin && !bulkEditing && unifiedData.length > 0 && (
                    <Button variant="outline" size="sm" className="ml-auto gap-2 font-mono text-xs" onClick={startBulkEdit}>
                      <Pencil className="w-3.5 h-3.5" /> Editar Todos
                    </Button>
                  )}
                  {isAdmin && bulkEditing && (
                    <div className="ml-auto flex gap-2">
                      <Button size="sm" className="gap-2 font-mono text-xs" onClick={saveBulkEdit} disabled={saving}>
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Salvar Tudo
                      </Button>
                      <Button variant="ghost" size="sm" className="gap-2 font-mono text-xs" onClick={() => setBulkEditing(false)}>
                        <X className="w-3.5 h-3.5" /> Cancelar
                      </Button>
                    </div>
                  )}
                </h3>
                {unifiedData.length === 0 ? (
                  <p className="text-sm text-muted-foreground font-mono text-center py-8">Nenhuma meta cadastrada para este período.</p>
                ) : (
                  <div className="overflow-x-auto">
                     <table className="w-full text-sm sm:text-base min-w-[900px]">
                      <thead>
                        <tr className="border-b border-border">
                           <th className="text-left py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Vendedor</th>
                           <th className="text-left py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Canal</th>
                           <th className="text-right py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Meta Mensal</th>
                           <th className="text-right py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Realiz.</th>
                           <th className="text-right py-3 px-2 text-sm font-mono uppercase text-muted-foreground">%</th>
                           <th className="text-right py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Meta Sem.</th>
                           <th className="text-right py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Bônus Sem.</th>
                           <th className="text-right py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Sem.R.</th>
                           <th className="text-left py-3 px-2 text-sm font-mono uppercase text-muted-foreground">Progresso Sem.</th>
                          <th className="text-center py-3 px-2 text-xs font-mono uppercase text-muted-foreground">
                            <span className="px-1 py-0.5 rounded bg-yellow-500/10 text-yellow-600 text-[10px]">Start</span>
                          </th>
                          <th className="text-center py-3 px-2 text-xs font-mono uppercase text-muted-foreground">
                            <span className="px-1 py-0.5 rounded bg-primary/10 text-primary text-[10px]">Média</span>
                          </th>
                          <th className="text-center py-3 px-2 text-xs font-mono uppercase text-muted-foreground">
                            <span className="px-1 py-0.5 rounded bg-accent/10 text-accent text-[10px]">Top</span>
                          </th>
                          <th className="text-center py-3 px-2 text-xs font-mono uppercase text-muted-foreground">
                            <span className="px-1 py-0.5 rounded bg-purple-500/10 text-purple-500 text-[10px]">Bônus</span>
                          </th>
                          <th className="text-center py-3 px-2 text-xs font-mono uppercase text-muted-foreground">Níveis (Start/Média/Top/Bônus)</th>
                          <th className="text-center py-3 px-2 text-xs font-mono uppercase text-muted-foreground">{bulkEditing ? "Formato" : "Faixa"}</th>
                          {isAdmin && <th className="text-right py-3 px-2 text-xs font-mono uppercase text-muted-foreground w-12">Del</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {unifiedData.map(({ goal: g, comm, realizado, cancelados, weekReal, pct, weekPct, weekMeta, weekFalta }) => {
                          const isEditing = bulkEditing && g.id && bulkValues[g.id];
                          const ev = g.id ? bulkValues[g.id] : null;
                          const tierColor = getTierColor(pct, comm, realizado);
                          const tierLabel = getTierLabel(pct, comm, realizado);

                          return (
                            <tr key={g.id} className="border-b border-border/50 hover:bg-secondary/30">
                              <td className="py-3 px-2 font-mono text-foreground text-base font-semibold">
                                {isEditing && ev ? (
                                  <div className="flex flex-col gap-1">
                                    <span className="text-xs text-muted-foreground">Vendedor</span>
                                    <input type="text" value={ev.vendedor || g.vendedor} readOnly className="w-full px-2 py-1.5 bg-secondary/50 border border-border rounded text-sm font-mono opacity-70 cursor-not-allowed" />
                                  </div>
                                ) : g.vendedor}
                              </td>
                              <td className="py-3 px-2 font-mono text-muted-foreground text-base">
                                {isEditing && ev ? (
                                  <div className="flex flex-col gap-1">
                                    <span className="text-xs text-muted-foreground">Canal</span>
                                    <select 
                                      value={ev.canal || g.canal || ""} 
                                      onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], canal: e.target.value}}))}
                                      className="w-full px-2 py-1.5 bg-secondary border border-border rounded text-sm font-mono"
                                    >
                                      <option value="">Todos</option>
                                      {canais.filter(c => c !== "Interna").map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                  </div>
                                ) : (g.canal || "Todos")}
                              </td>
                              <td className="py-3 px-2 font-mono text-primary font-bold text-right text-base">
                                {isEditing && ev ? (
                                  <input type="number" value={ev.meta_valor} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], meta_valor: e.target.value}}))}
                                    className="w-[120px] px-2 py-1.5 bg-secondary border border-border rounded text-base font-mono text-right" />
                                ) : g.meta_valor > 0 ? fmt(g.meta_valor) : "—"}
                              </td>
                              <td className="py-3 px-2 font-mono text-foreground text-right text-base font-bold">
                                <div>{fmt(realizado)}</div>
                                {cancelados > 0 && (
                                  <div className="text-[10px] text-destructive leading-none">-{fmt(cancelados)}</div>
                                )}
                              </td>
                              <td className={`py-3 px-2 font-mono font-bold text-right text-base ${tierColor}`}>{g.meta_valor > 0 ? `${pct}%` : "—"}</td>
                              
                              <td className="py-3 px-2 font-mono text-right text-base font-semibold" style={{ color: 'hsl(45 80% 55%)' }}>
                                {isEditing && ev ? (
                                  <input type="number" value={ev.meta_semanal} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], meta_semanal: e.target.value}}))}
                                    className="w-[120px] px-2 py-1.5 bg-secondary border border-border rounded text-base font-mono text-right" />
                                ) : g.meta_semanal > 0 ? fmt(g.meta_semanal) : (g.meta_valor > 0 ? <span className="text-muted-foreground text-xs" title="Meta mensal proporcional">~{fmt(g.meta_valor/4)}</span> : "—")}
                              </td>
                              <td className="py-3 px-2 font-mono text-right text-base font-semibold" style={{ color: 'hsl(45 80% 55%)' }}>
                                {isEditing && ev ? (
                                  <input type="number" value={ev.bonus_semanal} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], bonus_semanal: e.target.value}}))}
                                    className="w-[100px] px-2 py-1.5 bg-secondary border border-border rounded text-base font-mono text-right" />
                                ) : g.bonus_semanal > 0 ? fmt(g.bonus_semanal) : "—"}
                              </td>
                              <td className="py-3 px-2 font-mono text-foreground text-right text-base font-bold">{weekMeta > 0 ? fmt(weekReal) : "—"}</td>
                              
                              <td className="py-3 px-2">
                                {weekMeta > 0 ? (
                                  <div className="flex flex-col gap-1.5 min-w-[120px]">
                                    <div className="flex justify-between text-[10px] font-mono text-muted-foreground leading-none">
                                      <span className={weekPct >= 100 ? "text-emerald-500 font-bold" : "text-foreground font-bold"}>{weekPct}%</span>
                                      <span>{weekFalta > 0 ? `Falta ${fmt(weekFalta)}` : "Batida!"}</span>
                                    </div>
                                    <div className="h-1.5 w-full bg-secondary rounded-full overflow-hidden">
                                      <div className={`h-full transition-all ${weekPct >= 100 ? 'bg-emerald-500' : 'bg-primary'}`} style={{ width: `${Math.min(100, weekPct)}%` }} />
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground text-center block">—</span>
                                )}
                              </td>

                              {isEditing && ev ? (
                                <>
                                  <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_start} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_start: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                  <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_media} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_media: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                  <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_top} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_top: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                  <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_bonus} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_bonus: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                  <td className="py-2 px-1" colSpan={2}>
                                    <div className="flex flex-col gap-1">
                                      <select value={ev.tier_mode} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], tier_mode: e.target.value as any}}))} className="w-full px-1 py-1 bg-secondary border border-border rounded text-[10px] font-mono">
                                        <option value="pct">% da meta</option><option value="valor">Valor (R$)</option>
                                      </select>
                                      <select value={ev.thr_mode} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], thr_mode: e.target.value as any}}))} className="w-full px-1 py-1 bg-secondary border border-border rounded text-[10px] font-mono">
                                        <option value="pct">Níveis: %</option><option value="valor">Níveis: R$</option>
                                      </select>
                                    </div>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className={`py-3 px-2 font-mono text-center font-bold text-sm ${comm?.pct_start ? "text-yellow-600" : "text-muted-foreground"}`}>{fmtTier(comm?.pct_start, comm)}</td>
                                  <td className={`py-3 px-2 font-mono text-center font-bold text-sm ${comm?.pct_media ? "text-primary" : "text-muted-foreground"}`}>{fmtTier(comm?.pct_media, comm)}</td>
                                  <td className={`py-3 px-2 font-mono text-center font-bold text-sm ${comm?.pct_top ? "text-accent" : "text-muted-foreground"}`}>{fmtTier(comm?.pct_top, comm)}</td>
                                  <td className={`py-3 px-2 font-mono text-center font-bold text-sm ${comm?.pct_bonus ? "text-purple-500" : "text-muted-foreground"}`}>{fmtTier(comm?.pct_bonus, comm)}</td>
                                  <td className="py-3 px-2 font-mono text-center text-xs text-muted-foreground">{thrSummary(comm)}</td>
                                  <td className="py-3 px-2 font-mono text-center text-xs font-bold whitespace-nowrap">
                                    <span className={tierColor}>{tierLabel}</span>
                                  </td>
                                </>
                              )}

                              {isAdmin && (
                                <td className="py-3 px-2 text-right">
                                  <Button variant="ghost" size="icon" onClick={() => deleteEntry(g)} className="text-muted-foreground hover:text-destructive h-8 w-8">
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </AnimatedCard>
            </>
          </div>
      </AnimatedPage>
    </div>
  );
};

export default MetasPage;
