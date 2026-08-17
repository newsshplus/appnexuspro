import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useCachedData } from "@/hooks/useCachedData";
import { useSync } from "@/contexts/SyncContext";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Target, Plus, Trash2, Save, Loader2, Search, Copy, Pencil, Check, X } from "lucide-react";
import { MetasAiPlan } from "@/components/MetasAiPlan";
import CollectiveGoals from "@/components/CollectiveGoals";

import { toast } from "@/hooks/use-toast";
import { format, startOfMonth, endOfMonth, startOfWeek, addDays } from "date-fns";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { getJsonCache, removeCacheKey, setCacheString, setJsonCache } from "@/lib/persistent-cache";

const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const YEARS = [2024, 2025, 2026];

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
  /** Attainment levels: how much must be reached to unlock each tier */
  thr_mode?: "pct" | "valor";
  thr_start?: number;
  thr_media?: number;
  thr_top?: number;
  thr_bonus?: number;
}

/** Default attainment levels kept identical to the historical system behavior */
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

  // New entry forms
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
  // Attainment levels (editable, defaults = current system behavior)
  const [newThrMode, setNewThrMode] = useState<"pct" | "valor">("pct");
  const [newThrStart, setNewThrStart] = useState(String(DEFAULT_THR.start));
  const [newThrMedia, setNewThrMedia] = useState(String(DEFAULT_THR.media));
  const [newThrTop, setNewThrTop] = useState(String(DEFAULT_THR.top));
  const [newThrBonus, setNewThrBonus] = useState(String(DEFAULT_THR.bonus));

  // Bulk editing
  const [bulkEditing, setBulkEditing] = useState(false);
  const [bulkValues, setBulkValues] = useState<Record<string, { vendedor: string; canal: string; meta_valor: string; meta_semanal: string; bonus_semanal: string; pct_start: string; pct_media: string; pct_top: string; pct_bonus: string; tier_mode: "pct" | "valor"; thr_mode: "pct" | "valor"; thr_start: string; thr_media: string; thr_top: string; thr_bonus: string }>>({});


  // Clone dialog
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneTargetMonths, setCloneTargetMonths] = useState<string[]>([]);
  const [cloning, setCloning] = useState(false);
  const currentCacheKeyRef = useRef<string | null>(null);

  const loadData = useCallback(async (_force = false) => {
    const cacheKey = `metas_cache_v1_${selectedYear}_${selectedMonth}`;
    const cacheTsKey = `metas_cache_v1_ts_${selectedYear}_${selectedMonth}`;

    if (!_force && currentCacheKeyRef.current === cacheKey) {
      return;
    }

    if (!_force) {
      try {
        const cached = await getJsonCache<{
            allSalesData: SalesOrderMin[];
            canais: string[];
            goals: SellerGoal[];
            commissions: CommissionRate[];
          }>(cacheKey);
        if (cached) {
          setAllSalesData(cached.allSalesData || []);
          setCanais(cached.canais || []);
          setGoals(cached.goals || []);
          setCommissions(cached.commissions || []);
          currentCacheKeyRef.current = cacheKey;
          return;
        }
      } catch {}
    }

    startSync("Carregando metas");
    try {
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

      setAllSalesData(allRows);
      setCanais(nextCanais);

      const nextGoals = (goalsRes.data as SellerGoal[]) || [];
      const nextCommissions = (commRes.data as CommissionRate[]) || [];
      setGoals(nextGoals);
      setCommissions(nextCommissions);
      currentCacheKeyRef.current = cacheKey;
      updateProgress(95);

      try {
        setJsonCache(cacheKey, {
          allSalesData: allRows,
          canais: nextCanais,
          goals: nextGoals,
          commissions: nextCommissions,
        });
        setCacheString(cacheTsKey, String(Date.now()));
      } catch {
        try { removeCacheKey(cacheKey); removeCacheKey(cacheTsKey); } catch {}
      }
    } catch (err) {
      console.error(err);
    } finally {
      endSync();
    }
  }, [selectedMonth, selectedYear, startSync, updateProgress, endSync]);

  const bgRefreshMetas = useCallback(async (cacheKey: string, cacheTsKey: string) => {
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

      setAllSalesData(allRows);
      setCanais(nextCanais);
      setGoals((goalsRes.data as SellerGoal[]) || []);
      setCommissions((commRes.data as CommissionRate[]) || []);
      try {
        setJsonCache(cacheKey, { allSalesData: allRows, canais: [...new Set(allRows.map(d => d.categoria).filter(Boolean))].sort(), goals: goalsRes.data || [], commissions: commRes.data || [] });
        setCacheString(cacheTsKey, String(Date.now()));
      } catch {}
    } catch (err) {
      console.error("[bg-sync-metas]", err);
    } finally {
      endSync();
    }
  }, [selectedMonth, selectedYear, startSync, updateProgress, endSync]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (selectedMonth && selectedYear) {
      currentCacheKeyRef.current = null;
      void loadData(true);
    }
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

  // Sales realized per goal
  const goalRealized = useMemo(() => {
    const start = format(startOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const end = format(endOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const monthSales = allSalesData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < start || date > end) return false;
      if (d.categoria === "Interna") return false;
      // Consider Faturada as positive, Cancelada/Devolved as negative
      return d.status === "Faturada" || d.status === "Cancelada" || d.status.includes("Devol");
    });
    const map: Record<string, { total: number; cancellations: number }> = {};
    goals.forEach(g => {
      const key = `${g.vendedor}__${g.canal}`;
      const vendSales = monthSales.filter(s => s.vendedora === g.vendedor);
      const canalSales = g.canal ? vendSales.filter(s => s.categoria === g.canal) : vendSales;
      
      const pos = canalSales.filter(s => s.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const neg = canalSales.filter(s => s.status === "Cancelada" || s.status.includes("Devol")).reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      
      map[key] = { total: pos - neg, cancellations: neg };
    });
    return map;
  }, [allSalesData, goals, selectedYear, selectedMonth]);

  // Realized per seller (and per seller+canal) for the whole month — used by collective goals
  const { realizadoPorVendedor, realizadoPorVendedorCanal } = useMemo(() => {
    const start = format(startOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const end = format(endOfMonth(new Date(selectedYear, selectedMonth - 1)), "yyyy-MM-dd");
    const byVend: Record<string, number> = {};
    const byVendCanal: Record<string, number> = {};
    allSalesData.forEach(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < start || date > end) return;
      if (d.status !== "Faturada") return;
      if (d.categoria === "Interna") return;
      if (!d.vendedora) return;
      const val = d.valor_sem_frete || d.valor_total || 0;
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
    // Clamp week range to the selected month boundaries
    const monthStart = startOfMonth(new Date(selectedYear, selectedMonth - 1));
    const monthEnd = endOfMonth(monthStart);
    const clampedStart = weekStart < monthStart ? monthStart : weekStart;
    const clampedEnd = weekEnd > monthEnd ? monthEnd : weekEnd;
    const wStart = format(clampedStart, "yyyy-MM-dd");
    const wEnd = format(clampedEnd, "yyyy-MM-dd");
    // If the clamped range is invalid (week entirely outside selected month), return empty
    if (clampedStart > clampedEnd) {
      const emptyMap: Record<string, number> = {};
      goals.forEach(g => { emptyMap[`${g.vendedor}__${g.canal}`] = 0; });
      return emptyMap;
    }
    const weekSales = allSalesData.filter(d => {
      const date = d.data_pedido?.substring(0, 10);
      if (!date || date < wStart || date > wEnd) return false;
      if (d.categoria === "Interna") return false;
      return d.status === "Faturada" || d.status === "Cancelada" || d.status.includes("Devol");
    });
    const map: Record<string, number> = {};
    goals.forEach(g => {
      const key = `${g.vendedor}__${g.canal}`;
      const vendSales = weekSales.filter(s => s.vendedora === g.vendedor);
      const canalSales = g.canal ? vendSales.filter(s => s.categoria === g.canal) : vendSales;
      
      const pos = canalSales.filter(s => s.status === "Faturada").reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      const neg = canalSales.filter(s => s.status === "Cancelada" || s.status.includes("Devol")).reduce((s, d) => s + (d.valor_sem_frete || d.valor_total || 0), 0);
      
      map[key] = pos - neg;
    });
    return map;
  }, [allSalesData, goals, selectedYear, selectedMonth]);

  // Unified data: goals + commissions merged
  const unifiedData = useMemo(() => {
    return goals.map(g => {
      const comm = commissions.find(c => c.vendedor === g.vendedor && (c.canal === g.canal || (!c.canal && !g.canal)));
      const key = `${g.vendedor}__${g.canal}`;
      const metrics = goalRealized[key] || { total: 0, cancellations: 0 };
      const realizado = metrics.total;
      const cancelados = metrics.cancellations;
      const weekReal = weeklyRealized[key] || 0;
      const pct = g.meta_valor > 0 ? Math.round((realizado / g.meta_valor) * 100) : 0;
      const weekPct = g.meta_semanal > 0 ? Math.round((weekReal / g.meta_semanal) * 100) : 0;
      return { goal: g, comm: comm || null, realizado, cancelados, weekReal, pct, weekPct };
    });
  }, [goals, commissions, goalRealized, weeklyRealized]);

  const addEntry = async () => {
    if (!newVendedor) return;
    setSaving(true);
    try {
      // Save goal
      if (parseFloat(newMetaValor) > 0 || parseFloat(newMetaSemanal) > 0) {
        const { error } = await supabase.from("seller_goals").upsert({
          vendedor: newVendedor, mes: selectedMonth, ano: selectedYear,
          meta_valor: parseFloat(newMetaValor) || 0, canal: newCanal || "",
          meta_semanal: parseFloat(newMetaSemanal) || 0,
          bonus_semanal: parseFloat(newBonusSemanal) || 0,
        }, { onConflict: "vendedor,mes,ano,canal" });
        if (error) throw error;
      }
      // Save commission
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
    setSaving(true);
    try {
      for (const { goal: g, comm } of unifiedData) {
        if (!g.id || !bulkValues[g.id]) continue;
        const ev = bulkValues[g.id];

        // Only update goal fields that changed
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

        // Only update commission if values actually changed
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
    if (g.id) await supabase.from("seller_goals").delete().eq("id", g.id);
    loadData(true);
  };

  // Clone to multiple months
  const handleClone = async () => {
    if (cloneTargetMonths.length === 0) return;
    setCloning(true);
    try {
      let goalCount = 0;
      let commCount = 0;

      for (const target of cloneTargetMonths) {
        const [tYear, tMonth] = target.split("-").map(Number);
        
        // Invalidate cache for target month
        removeCacheKey(`metas_cache_v1_${tYear}_${tMonth}`);
        removeCacheKey(`metas_cache_v1_ts_${tYear}_${tMonth}`);

        // Clone goals
        for (const g of goals) {
          await supabase.from("seller_goals").upsert({
            vendedor: g.vendedor, mes: tMonth, ano: tYear,
            meta_valor: g.meta_valor, meta_semanal: g.meta_semanal, bonus_semanal: g.bonus_semanal, canal: g.canal || "",
          }, { onConflict: "vendedor,mes,ano,canal" });
          goalCount++;
        }

        // Clone commissions (commissions are global)
        for (const c of commissions) {
          await supabase.from("commission_rates").upsert({
            vendedor: c.vendedor, canal: c.canal || "",
            percentual: c.percentual,
            pct_start: c.pct_start, pct_media: c.pct_media,
            pct_top: c.pct_top, pct_bonus: c.pct_bonus,
          }, { onConflict: "vendedor,canal" });
          commCount++;
        }
      }

      toast({ title: `Clonado com sucesso`, description: `${goalCount} metas e ${commCount} comissões para ${cloneTargetMonths.length} mês(es)` });
      setCloneOpen(false);
      setCloneTargetMonths([]);
      // Reload current month just in case
      loadData(true);
    } catch (err: any) {
      toast({ title: "Erro ao clonar", description: err.message, variant: "destructive" });
    } finally { setCloning(false); }
  };

  const toggleCloneMonth = (key: string) => {
    setCloneTargetMonths(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  };

  const fmt = (val: number) => `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  /** Attainment level required for a tier (editable per seller/canal) */
  const thrOf = (comm: CommissionRate | null, key: "start" | "media" | "top" | "bonus") => {
    const raw = comm ? (comm as any)[`thr_${key}`] : undefined;
    const num = raw == null ? NaN : Number(raw);
    return Number.isFinite(num) && num > 0 ? num : DEFAULT_THR[key];
  };

  /** Reached when realizado (R$) or pct (%) hits the configured attainment level */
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

  /** Renders a commission rate as % or R$ according to the commission's chosen format */
  const fmtTier = (val: number | undefined, comm: CommissionRate | null) => {
    if (!val) return "—";
    return comm?.tier_mode === "valor" ? fmt(val) : `${val}%`;
  };

  /** Renders the attainment levels summary, e.g. "60/80/100/101%" or values in R$ */
  const thrSummary = (comm: CommissionRate | null) => {
    const vals = (["start", "media", "top", "bonus"] as const).map(k => thrOf(comm, k));
    return comm?.thr_mode === "valor"
      ? vals.map(v => v.toLocaleString("pt-BR")).join(" / ") + " R$"
      : vals.join(" / ") + "%";
  };


  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <DashboardHeader title="Metas & Comissões" subtitle="Gerencie metas e comissões unificadas por vendedor e canal" />

          <div className="space-y-6">
            {/* Period selector + Clone */}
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
                    {MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div className="text-sm font-mono text-muted-foreground bg-secondary/50 px-4 py-2.5 rounded-lg border border-border">
                  <span className="text-primary font-bold">{vendedoresDoMes.length}</span> vendedor(es) com vendas
                </div>

                {isAdmin && (
                  <Dialog open={cloneOpen} onOpenChange={setCloneOpen}>
                    <DialogTrigger asChild>
                      <Button variant="outline" className="gap-2 font-mono text-sm">
                        <Copy className="w-4 h-4" /> Clonar para outros meses
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="max-w-lg">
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
                )}
              </div>
            </AnimatedCard>

            {(
              <>
                {/* Add Form */}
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

                    {/* Attainment levels (editable) */}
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

                {/* Unified Table */}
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
                          {unifiedData.map(({ goal: g, comm, realizado, cancelados, weekReal, pct, weekPct }) => {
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
                                  ) : g.meta_semanal > 0 ? fmt(g.meta_semanal) : "—"}
                                </td>
                                <td className="py-3 px-2 font-mono text-right text-base font-semibold" style={{ color: 'hsl(45 80% 55%)' }}>
                                  {isEditing && ev ? (
                                    <input type="number" value={ev.bonus_semanal} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], bonus_semanal: e.target.value}}))}
                                      className="w-[100px] px-2 py-1.5 bg-secondary border border-border rounded text-base font-mono text-right" />
                                  ) : g.bonus_semanal > 0 ? fmt(g.bonus_semanal) : "—"}
                                </td>
                                <td className="py-3 px-2 font-mono text-foreground text-right text-base font-bold">{g.meta_semanal > 0 ? fmt(weekReal) : "—"}</td>
                                {isEditing && ev ? (
                                  <>
                                    <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_start} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_start: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                    <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_media} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_media: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                    <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_top} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_top: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                    <td className="py-2 px-1"><input type="number" step="0.01" value={ev.pct_bonus} onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], pct_bonus: e.target.value}}))} className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" /></td>
                                  </>
                                ) : (
                                  <>
                                    <td className="py-3 px-2 font-mono text-center text-base text-muted-foreground">{fmtTier(comm?.pct_start, comm)}</td>
                                    <td className="py-3 px-2 font-mono text-center text-base" style={{ color: 'hsl(45 80% 55%)' }}>{fmtTier(comm?.pct_media, comm)}</td>
                                    <td className="py-3 px-2 font-mono text-center text-base text-accent">{fmtTier(comm?.pct_top, comm)}</td>
                                    <td className="py-3 px-2 font-mono text-center text-base text-purple-500">{fmtTier(comm?.pct_bonus, comm)}</td>

                                  </>
                                )}
                                {isEditing && ev ? (
                                  <td className="py-2 px-1">
                                    <div className="flex items-center gap-1 justify-center">
                                      {(["thr_start", "thr_media", "thr_top", "thr_bonus"] as const).map(k => (
                                        <input key={k} type="number" step="0.01" value={ev[k]}
                                          onChange={e => setBulkValues(v => ({ ...v, [g.id!]: { ...v[g.id!], [k]: e.target.value } }))}
                                          className="w-[70px] px-1 py-1 bg-secondary border border-border rounded text-base font-mono text-center" />
                                      ))}
                                      <select value={ev.thr_mode}
                                        onChange={e => setBulkValues(v => ({ ...v, [g.id!]: { ...v[g.id!], thr_mode: e.target.value as "pct" | "valor" } }))}
                                        className="px-1 py-1 bg-secondary border border-border rounded text-base font-mono">
                                        <option value="pct">%</option>
                                        <option value="valor">R$</option>
                                      </select>
                                    </div>
                                  </td>
                                ) : (
                                  <td className="py-3 px-2 font-mono text-center text-sm text-muted-foreground whitespace-nowrap">{thrSummary(comm)}</td>
                                )}
                                {isEditing && ev ? (
                                  <td className="py-2 px-1">
                                    <select value={ev.tier_mode}
                                      onChange={e => setBulkValues(v => ({...v, [g.id!]: {...v[g.id!], tier_mode: e.target.value as "pct" | "valor"}}))}
                                      className="px-1 py-1 bg-secondary border border-border rounded text-base font-mono">
                                      <option value="pct">%</option>
                                      <option value="valor">R$</option>
                                    </select>
                                  </td>
                                ) : (
                                  <td className={`py-3 px-2 font-mono text-center text-base font-bold ${tierColor}`}>{tierLabel}</td>
                                )}

                                {isAdmin && (
                                  <td className="py-3 px-2 text-right">
                                    <button onClick={() => deleteEntry(g)} className="p-1.5 rounded-md hover:bg-destructive/10 text-destructive"><Trash2 className="w-4 h-4" /></button>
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

                {/* Collective Goals */}
                <AnimatedCard delay={0.14} hover={false} className="rounded-xl border border-border bg-card p-6">
                  <CollectiveGoals
                    mes={selectedMonth}
                    ano={selectedYear}
                    canais={canais}
                    vendedores={allVendedores}
                    isAdmin={isAdmin}
                    realizadoPorVendedor={realizadoPorVendedor}
                    realizadoPorVendedorCanal={realizadoPorVendedorCanal}
                  />
                </AnimatedCard>

                {/* AI Action Plan */}

                {isAdmin && unifiedData.length > 0 && (
                  <AnimatedCard delay={0.16} hover={false} className="rounded-xl border border-border bg-card p-6">
                    <MetasAiPlan
                      periodLabel={`${MONTHS[selectedMonth - 1]} ${selectedYear}`}
                      sellersData={unifiedData.map(({ goal: g, comm, realizado, cancelados, pct, weekReal }) => ({
                        vendedor: g.vendedor,
                        canal: g.canal || "Todos",
                        meta_valor: g.meta_valor,
                        realizado,
                        cancelados,
                        pct,
                        faixa: getTierLabel(pct, comm, realizado),
                        falta: Math.max(0, g.meta_valor - realizado),
                        meta_semanal: g.meta_semanal,
                        bonus_semanal: g.bonus_semanal,
                        weekReal,
                        pct_start: comm?.pct_start || 0,
                        pct_media: comm?.pct_media || 0,
                        pct_top: comm?.pct_top || 0,
                        pct_bonus: comm?.pct_bonus || 0,
                        tier_mode: comm?.tier_mode === "valor" ? "valor" : "pct",
                        thr_mode: comm?.thr_mode === "valor" ? "valor" : "pct",
                        thr_start: thrOf(comm, "start"),
                        thr_media: thrOf(comm, "media"),
                        thr_top: thrOf(comm, "top"),
                        thr_bonus: thrOf(comm, "bonus"),
                      }))}
                    />
                  </AnimatedCard>
                )}
              </>
            )}
          </div>
        </AnimatedPage>
      </main>
    </div>
  );
};

export default MetasPage;
