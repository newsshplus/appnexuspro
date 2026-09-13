import { useState, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { format, startOfMonth, endOfMonth } from "date-fns";

export interface CouponOrderData {
  increment_id: string;
  created_at: string;
  coupon_code: string;
  discount_description: string;
  subtotal: number;
  discount_amount: number;
  grand_total: number;
}

export interface CouponSummary {
  totalUses: number;
  sumSubtotal: number;
  sumDiscount: number;
  sumGrandTotal: number;
}

export function useMagentoCoupons(month: number, year: number) {
  const [data, setData] = useState<CouponOrderData[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [summary, setSummary] = useState<CouponSummary>({
    totalUses: 0,
    sumSubtotal: 0,
    sumDiscount: 0,
    sumGrandTotal: 0
  });

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const startDateObj = startOfMonth(new Date(year, month - 1));
      const endDateObj = endOfMonth(new Date(year, month - 1));
      
      // Magento searchCriteria expected date format: YYYY-MM-DD HH:mm:ss
      const startDate = format(startDateObj, "yyyy-MM-dd 00:00:00");
      const endDate = format(endDateObj, "yyyy-MM-dd 23:59:59");

      const { data: resData, error: invokeError } = await supabase.functions.invoke("magento-coupons-report", {
        body: { startDate, endDate }
      });

      if (invokeError) throw invokeError;
      if (resData?.error) throw new Error(resData.error);

      const items: CouponOrderData[] = resData?.items || [];
      setData(items);

      const newSummary = items.reduce((acc, curr) => {
        acc.totalUses += 1;
        acc.sumSubtotal += curr.subtotal;
        acc.sumDiscount += curr.discount_amount;
        acc.sumGrandTotal += curr.grand_total;
        return acc;
      }, {
        totalUses: 0,
        sumSubtotal: 0,
        sumDiscount: 0,
        sumGrandTotal: 0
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
