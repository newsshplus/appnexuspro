import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { deals, type Quote } from "@/lib/intelligence/lot8";
import { fetchAll } from "@/pages/intelligence/shared";

const COLS = "id,created_at,paid_at,status,seller_id,seller_name,customer_name,customer_email,customer_phone,subtotal,discount_value,shipping_value,total_value,payment_mode,items,whatsapp_conversation_id";
/** Orçamentos do PDV dos últimos 12 meses, já agrupados em negociações. Cada vendedor lê só os próprios. */
export function useQuotes() {
  const { user, isAdmin } = useAuth();
  const q = useQuery({ queryKey: ["quotes-year", user?.id, isAdmin], enabled: !!user, staleTime: 5 * 60_000, retry: false, queryFn: async () => {
    const since = new Date(Date.now() - 365 * 86400_000).toISOString(), read = (cols: string) => fetchAll<Quote>((a, b) => { let r = (supabase as any).from("pdv_orders").select(cols).neq("status", "draft").gte("created_at", since); if (!isAdmin) r = r.eq("seller_id", user!.id); return r.order("created_at", { ascending: false }).order("id").range(a, b); });
    // O motivo de perda vem de um SQL opcional: sem ele, a análise segue sem essa parte.
    try { return await read(`${COLS},lost_reason`); } catch (e: any) { if (String(e?.code) !== "42703" && !/lost_reason/.test(String(e?.message))) throw e; return read(COLS); } } });
  const list = useMemo(() => (q.data ? deals(q.data) : null), [q.data]);
  return { deals: list, quotes: q.data, loading: q.isLoading, error: q.error as Error | null, refetch: q.refetch };
}
/** Pessoas da equipe comercial, uma vez cada. */
export const useTeam = () => useQuery({ queryKey: ["sales-team"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const { data, error } = await (supabase as any).from("seller_assignments").select("user_id,seller_name"); if (error) throw error; return [...new Map<string, string>((data || []).map((s: any) => [s.user_id, s.seller_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])); } });
