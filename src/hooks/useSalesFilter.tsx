import { useMemo, useEffect, useState, useRef, useCallback } from "react";
import { useAuth } from "./useAuth";
import { supabase } from "@/integrations/supabase/client";
import { startOfDay, endOfDay, subDays, startOfMonth } from "date-fns";

/**
 * Returns a filter function and metadata for filtering sales based on user role.
 * - Admin / Financeiro: see all sales
 * - Regular user with seller_assignment: see own sales + same category sellers' sales
 * - No assignment: see nothing
 */
export function useSalesFilter() {
  const { isAdmin, isFinanceiro, isGerente, sellerAssignment, accessReady } = useAuth();
  const [categorySellers, setCategorySellers] = useState<string[]>([]);

  const [period, setPeriod] = useState<"hoje" | "7d" | "30d" | "custom">("30d");
  const [dateFrom, setDateFrom] = useState<Date>(() => startOfMonth(new Date()));
  const [dateTo, setDateTo] = useState<Date>(() => new Date());
  const [channel, setChannel] = useState<string>("all");
  const [isCustomDateRange, setIsCustomDateRange] = useState(false);

  useEffect(() => {
    const now = new Date();
    if (period === "hoje") {
      setDateFrom(startOfDay(now));
      setDateTo(endOfDay(now));
      setIsCustomDateRange(false);
    } else if (period === "7d") {
      setDateFrom(subDays(now, 7));
      setDateTo(now);
      setIsCustomDateRange(false);
    } else if (period === "30d") {
      setDateFrom(subDays(now, 30));
      setDateTo(now);
      setIsCustomDateRange(false);
    } else if (period === "custom") {
      setIsCustomDateRange(true);
    }
  }, [period]);

  useEffect(() => {
    if (isAdmin || isFinanceiro || isGerente || !sellerAssignment?.category_ids?.length) return;
    
    let isMounted = true;

    const fetchSellers = async () => {
      try {
        const { data, error } = await supabase
          .from("seller_assignments")
          .select("seller_name, category_id")
          .in("category_id", sellerAssignment.category_ids);
        
        if (error) throw error;
        
        if (isMounted) {
          setCategorySellers(data?.map(d => d.seller_name) || []);
        }
      } catch (err) {
        console.error("Error loading category sellers:", err);
      }
    };

    void fetchSellers();

    return () => { isMounted = false; };
  }, [isAdmin, isFinanceiro, isGerente, sellerAssignment]);

  const canSeeAll = isAdmin || isFinanceiro || isGerente;
  const filterReady = accessReady && (canSeeAll || !sellerAssignment || sellerAssignment.category_ids.length === 0 || categorySellers.length > 0);

  const allowedSellers = useMemo(() => {
    if (canSeeAll) return null;
    if (!sellerAssignment) return [] as string[];
    const set = new Set<string>([sellerAssignment.seller_name]);
    categorySellers.forEach(s => set.add(s));
    return Array.from(set);
  }, [canSeeAll, sellerAssignment, categorySellers]);

  const filterSales = useMemo(() => {
    return <T extends { vendedora?: string; data_pedido?: string; canal?: string; categoria?: string }>(
      sales: T[],
      options?: { applyDateFilter?: boolean; applyChannelFilter?: boolean }
    ) => {
      let result = sales;

      if (!canSeeAll) {
        if (!allowedSellers || allowedSellers.length === 0) return [] as T[];
        const allowed = new Set(allowedSellers.map(s => s.trim().toLowerCase()));
        result = result.filter(s => s.vendedora && allowed.has(s.vendedora.trim().toLowerCase()));
      }

      if (options?.applyDateFilter && dateFrom && dateTo) {
        const fromStr = dateFrom.toISOString().substring(0, 10);
        const toStr = dateTo.toISOString().substring(0, 10);
        result = result.filter(s => {
          if (!s.data_pedido) return false;
          const d = s.data_pedido.substring(0, 10);
          return d >= fromStr && d <= toStr;
        });
      }

      if (options?.applyChannelFilter && channel && channel !== "all") {
        const cLower = channel.toLowerCase();
        result = result.filter(s => 
          (s.canal && s.canal.toLowerCase() === cLower) || 
          (s.categoria && s.categoria.toLowerCase() === cLower)
        );
      }

      return result;
    };
  }, [canSeeAll, allowedSellers, dateFrom, dateTo, channel]);

  const filterSalesRef = useRef(filterSales);

  useEffect(() => {
    filterSalesRef.current = filterSales;
  }, [filterSales]);

  const stableFilterSales = useCallback(
    <T extends { vendedora?: string; data_pedido?: string; canal?: string; categoria?: string }>(
      sales: T[],
      options?: { applyDateFilter?: boolean; applyChannelFilter?: boolean }
    ): T[] => filterSalesRef.current(sales, options),
    []
  );

  return { 
    filterSales: stableFilterSales, 
    canSeeAll, 
    allowedSellers, 
    filterReady,
    period, setPeriod,
    dateFrom, setDateFrom,
    dateTo, setDateTo,
    channel, setChannel,
    isCustomDateRange
  };
}
