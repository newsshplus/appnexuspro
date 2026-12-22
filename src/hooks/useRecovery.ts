import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { withCustomerKeys } from "@/lib/customer-segments";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { useSellerScope } from "@/lib/intelligence/useSellerScope";
import { fetchAll } from "@/pages/intelligence/shared";
import { CONTACT_ACTION, buildRecovery, contactDetails, leadCode, outcomes, readContact, resting, type Contact, type Lead } from "../../supabase/functions/_shared/recovery";
import { contactShare } from "../../supabase/functions/_shared/sales-contact";
import { loadDeals } from "../../supabase/functions/_shared/recovery-data";

const db = supabase as any;

/** Lista de recuperação de vendas, contatos já registrados e resultado. Mesma regra do aviso diário no sino. */
export function useRecovery() {
  const { userId, isAdmin, sellerName, canSee } = useSellerScope();
  const client = useQueryClient();
  const main = useQuery({
    queryKey: ["recovery", userId], enabled: !!userId, staleTime: 10 * 60_000,
    queryFn: async () => {
      const [{ rows: raw }, { deals, failed }] = await Promise.all([loadPurchaseRows(), loadDeals(db)]);
      const rows = withCustomerKeys(raw);
      return { rows, failed, share: contactShare(rows), ...buildRecovery(rows, deals) };
    },
  });
  const log = useQuery({
    queryKey: ["recovery-contacts", userId], enabled: !!userId, staleTime: 60_000,
    queryFn: async () => (await fetchAll<any>((a, b) => db.from("activity_logs").select("id,user_id,details,created_at").eq("action", CONTACT_ACTION)
      .gte("created_at", new Date(Date.now() - 365 * 86_400_000).toISOString()).order("created_at", { ascending: false }).order("id").range(a, b)))
      .map(readContact).filter((c): c is Contact => !!c),
  });
  const contacts = log.data;
  const leads = useMemo(() => {
    const rest = resting(contacts || []);
    // Cliente com histórico é de quem já vende para ele; sem histórico, de quem recebeu o carrinho ou fez o orçamento.
    return (main.data?.leads || []).filter((l) => !rest.has(leadCode(l.key)) && (l.seller || !l.sellerId ? canSee(l.seller) : isAdmin || !sellerName || l.sellerId === userId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [main.data, contacts, isAdmin, sellerName, userId]);
  const result = useMemo(() => (main.data && contacts ? outcomes(isAdmin ? contacts : contacts.filter((c) => c.userId === userId), main.data.rows) : null), [main.data, contacts, isAdmin, userId]);
  const team = useMemo(() => {
    if (!isAdmin || !main.data || !contacts) return [];
    return [...new Set(contacts.map((c) => c.userId || ""))].filter(Boolean).map((id) => ({ id, ...outcomes(contacts.filter((c) => c.userId === id), main.data.rows) })).filter((r) => r.contacted).sort((a, b) => b.revenue - a.revenue);
  }, [main.data, contacts, isAdmin]);

  /** Registra o contato sem guardar nome, e-mail nem telefone. */
  const register = async (l: Lead, how: Contact["how"]) => {
    const { error } = await db.from("activity_logs").insert({ user_id: userId, action: CONTACT_ACTION, details: contactDetails(l, how), page: "/vendas" });
    if (error) throw error;
    await client.invalidateQueries({ queryKey: ["recovery-contacts"] });
  };
  return {
    leads, result, team, register, isAdmin, loading: main.isLoading || log.isLoading, error: (main.error || log.error) as Error | null,
    future: main.data?.future, test: main.data?.test, enough: main.data?.enough, share: main.data?.share, failed: main.data?.failed || [],
    refresh: () => Promise.all([main.refetch(), log.refetch()]),
  };
}
