import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Fonte única de verdade para "Carrinhos abandonados no período".
 *
 * Suporta duas fontes:
 *  - "crm"     → tabela `abandoned_carts` (enriquecida, com follow-ups). Usada pela
 *                tela operacional AbandonedCartsPage.
 *  - "magento" → tabela `magento_abandoned_carts` (snapshot cru). Usada por relatórios.
 *
 * Retorna sempre uma lista normalizada + os dados crus, para que a contagem seja
 * consistente entre telas que compartilhem a mesma fonte.
 */
export type AbandonedCartsSource = "crm" | "magento";

export interface AbandonedCartNormalized {
  id: string;
  quoteId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  totalValue: number;
  itemsCount: number;
  items: any[];
  createdAt: string | null;
  updatedAt: string | null;
  checkoutStep: string | null;
  raw: any;
}

export interface UseAbandonedCartsPeriodOptions {
  source?: AbandonedCartsSource;
  from?: Date | null;
  to?: Date | null;
  /** Se true e source='crm', inclui `follow_ups (*)` no raw. */
  includeFollowUps?: boolean;
  enabled?: boolean;
}

function normalizeCrm(row: any): AbandonedCartNormalized {
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    id: row.id,
    quoteId: row.magento_quote_id ?? null,
    customerName: row.customer_name ?? null,
    customerEmail: row.customer_email ?? null,
    customerPhone: row.phone ?? null,
    totalValue: Number(row.total_value || 0),
    itemsCount: Number(row.items_count ?? items.length ?? 0),
    items,
    createdAt: row.updated_at ?? null,
    updatedAt: row.updated_at ?? null,
    checkoutStep: null,
    raw: row,
  };
}

function normalizeMagento(row: any): AbandonedCartNormalized {
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    id: row.id,
    quoteId: row.magento_quote_id ?? row.quote_id ?? null,
    customerName: row.customer_name ?? null,
    customerEmail: row.customer_email ?? null,
    customerPhone: row.phone ?? row.customer_phone ?? null,
    totalValue: Number(row.total_value || 0),
    itemsCount: items.length,
    items,
    createdAt: row.created_at ?? row.updated_at ?? null,
    updatedAt: row.updated_at ?? null,
    checkoutStep: row.checkout_step ?? null,
    raw: row,
  };
}

export function useAbandonedCartsPeriod(opts: UseAbandonedCartsPeriodOptions = {}) {
  const { source = "magento", from, to, includeFollowUps = false, enabled = true } = opts;
  const [data, setData] = useState<AbandonedCartNormalized[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const fetchData = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      if (source === "crm") {
        const select = includeFollowUps ? "*, follow_ups (*)" : "*";
        let q = supabase.from("abandoned_carts").select(select).order("updated_at", { ascending: false });
        if (from) q = q.gte("updated_at", from.toISOString());
        if (to) q = q.lte("updated_at", to.toISOString());
        const { data: rows, error: err } = await q;
        if (err) throw err;
        setData((rows || []).map(normalizeCrm));
      } else {
        let q = supabase.from("magento_abandoned_carts").select("*").order("updated_at", { ascending: false });
        if (from) q = q.gte("updated_at", from.toISOString());
        if (to) q = q.lte("updated_at", to.toISOString());
        const { data: rows, error: err } = await q;
        if (err) throw err;
        setData((rows || []).map(normalizeMagento));
      }
    } catch (e: any) {
      setError(e);
      setData([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, from?.getTime(), to?.getTime(), includeFollowUps, enabled]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const totalValue = data.reduce((a, c) => a + c.totalValue, 0);
  const avgValue = data.length > 0 ? totalValue / data.length : 0;

  const raw = useMemo(() => data.map((d) => d.raw), [data]);

  return {
    data,
    /** Linhas cruas (compatível com componentes que já esperam a forma nativa da tabela). */
    raw,
    count: data.length,
    totalValue,
    avgValue,
    loading,
    error,
    refetch: fetchData,
  };
}
