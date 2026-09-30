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
      const { data: resData, error: invokeError } = await supabase.functions.invoke("magento-coupons-report", {
        body: { month, year }
      });

      if (invokeError) throw invokeError;
      if (resData?.error) throw new Error(resData.error);
      if (resData?.ok === false) throw new Error(resData.error || "Relatório indisponível");

      // A edge devolve `{ ok, coupons, summary }`. Antes o hook aceitava só
      // array e descartava qualquer outra forma, zerando a tabela sem erro.
      const raw = resData?.coupons ?? resData;
      const items: CouponOrderData[] = Array.isArray(raw) ? raw : [];

      setData(items);
      setSummary({
        uses: items.reduce((a, c) => a + c.uses, 0),
        subtotal: items.reduce((a, c) => a + c.subtotal, 0),
        discount: items.reduce((a, c) => a + c.discount_amount, 0),
        total: items.reduce((a, c) => a + c.grand_total, 0),
      });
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
