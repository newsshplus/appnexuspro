import { useState, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface CouponOrderData {
  interval: string;
  coupon_code: string;
  discount_description: string;
  uses: number;
  subtotal: number;
  discount_amount: number;
  grand_total: number;
}

export interface CouponSummary {
  uses: number;
  subtotal: number;
  discount: number;
  total: number;
}

export function useMagentoCoupons(month: number, year: number) {
  const [data, setData] = useState<CouponOrderData[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [summary, setSummary] = useState<CouponSummary>({
    uses: 0,
    subtotal: 0,
    discount: 0,
    total: 0
  });

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Invoca a Edge Function magento-coupons-report recém-criada
      const { data: resData, error: invokeError } = await supabase.functions.invoke("magento-coupons-report", {
        body: { month, year }
      });

      if (invokeError) throw invokeError;
      if (resData?.error) throw new Error(resData.error);

      const items: CouponOrderData[] = Array.isArray(resData) ? resData : [];
      setData(items);

      const newSummary = items.reduce((acc, curr) => {
        acc.uses += curr.uses;
        acc.subtotal += curr.subtotal;
        acc.discount += curr.discount_amount;
        acc.total += curr.grand_total;
        return acc;
      }, {
        uses: 0,
        subtotal: 0,
        discount: 0,
        total: 0
      });
      setSummary(newSummary);

    } catch (err: any) {
      console.error("Error fetching magento coupons via API:", err);
      setError(err);
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { data, loading, error, summary, refetch: fetchData };
}
