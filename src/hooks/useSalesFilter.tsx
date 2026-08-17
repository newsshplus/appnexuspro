import { useMemo, useEffect, useState, useRef, useCallback } from "react";
import { useAuth } from "./useAuth";
import { supabase } from "@/integrations/supabase/client";

/**
 * Returns a filter function and metadata for filtering sales based on user role.
 * - Admin / Financeiro: see all sales
 * - Regular user with seller_assignment: see own sales + same category sellers' sales
 * - No assignment: see nothing
 */
export function useSalesFilter() {
  const { isAdmin, isFinanceiro, sellerAssignment, accessReady } = useAuth();
  const [categorySellers, setCategorySellers] = useState<string[]>([]);

  useEffect(() => {
    if (isAdmin || isFinanceiro || !sellerAssignment?.category_ids?.length) return;
    
    let isMounted = true;

    // Load all sellers in any of the same categories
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
  }, [isAdmin, isFinanceiro, sellerAssignment]);

  const canSeeAll = isAdmin || isFinanceiro;
  const filterReady = accessReady && (canSeeAll || !sellerAssignment || sellerAssignment.category_ids.length === 0 || categorySellers.length > 0);

  const allowedSellers = useMemo(() => {
    if (canSeeAll) return null; // null means no filter
    if (!sellerAssignment) return [] as string[];
    const set = new Set<string>([sellerAssignment.seller_name]);
    categorySellers.forEach(s => set.add(s));
    return Array.from(set);
  }, [canSeeAll, sellerAssignment, categorySellers]);

  const filterSales = useMemo(() => {
    if (canSeeAll) return <T extends { vendedora: string }>(sales: T[]) => sales;
    if (!allowedSellers || allowedSellers.length === 0) return <T extends { vendedora: string }>(_sales: T[]) => [] as T[];
    const allowed = new Set(allowedSellers.map(s => s.trim().toLowerCase()));
    return <T extends { vendedora: string }>(sales: T[]) =>
      sales.filter(s => allowed.has(s.vendedora.trim().toLowerCase()));
  }, [canSeeAll, allowedSellers]);

  // Stable ref so consumers don't re-render / re-fetch when the function identity changes
  const filterSalesRef = useRef(filterSales);

  useEffect(() => {
    filterSalesRef.current = filterSales;
  }, [filterSales]);

  const stableFilterSales = useCallback(
    <T extends { vendedora: string }>(sales: T[]): T[] => filterSalesRef.current(sales),
    []
  );

  return { filterSales: stableFilterSales, canSeeAll, allowedSellers, filterReady };
}
