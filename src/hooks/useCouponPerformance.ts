import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Fonte única de verdade para "Desempenho de Cupons".
 * Agrega pedidos de `magento_orders` pelo `coupon_code` no período informado.
 *
 * Substitui as implementações duplicadas em:
 *  - EcommerceDashboard.tsx
 *  - AdvancedBIPage.tsx (aba Comercial)
 *  - EcommerceDashboard.tsx (state morto anterior)
 */
export interface CouponPerformanceRow {
  code: string;
  count: number;
  discount: number;
  revenue: number;
}

export interface UseCouponPerformanceOptions {
  from?: Date | null;
  to?: Date | null;
  /**
   * Lista de códigos permitidos (case-insensitive). `null`/`undefined` = sem restrição.
   * Passe `null` para admin ou quando o usuário não tem mapeamento restritivo.
   */
  allowedCoupons?: string[] | null;
  /** Se `false`, não dispara a busca (útil enquanto o range é escolhido). */
  enabled?: boolean;
}

export function useCouponPerformance(opts: UseCouponPerformanceOptions) {
  const { from, to, allowedCoupons, enabled = true } = opts;
  const [data, setData] = useState<CouponPerformanceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const allowedKey = allowedCoupons === null || allowedCoupons === undefined
    ? "__all__"
    : allowedCoupons.map((c) => String(c).toUpperCase()).sort().join(",");

  const fetchData = useCallback(async () => {
    if (!enabled || !from || !to) return;
    setLoading(true);
    setError(null);
    try {
      const fromStr = from.toISOString();
      const toStr = to.toISOString();

      const { data: orders, error: err } = await supabase
        .from("magento_orders")
        .select("coupon_code, discount_amount, total_amount")
        .gte("order_date", fromStr)
        .lte("order_date", toStr)
        .not("coupon_code", "is", null);

      if (err) throw err;

      const filterSet = allowedCoupons && allowedCoupons.length > 0
        ? new Set(allowedCoupons.map((c) => String(c).toUpperCase()))
        : null;

      const map: Record<string, CouponPerformanceRow> = {};
      (orders || []).forEach((o: any) => {
        if (!o.coupon_code) return;
        const code = String(o.coupon_code).toUpperCase();
        if (filterSet && !filterSet.has(code)) return;
        if (!map[code]) map[code] = { code, count: 0, discount: 0, revenue: 0 };
        map[code].count += 1;
        map[code].discount += Number(o.discount_amount || 0);
        map[code].revenue += Number(o.total_amount || 0);
      });

      const rows = Object.values(map).sort((a, b) => b.discount - a.discount);
      setData(rows);
    } catch (e: any) {
      setError(e);
      setData([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.getTime(), to?.getTime(), allowedKey, enabled]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { data, loading, error, refetch: fetchData };
}
