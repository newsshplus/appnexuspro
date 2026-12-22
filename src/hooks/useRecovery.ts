import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { withCustomerKeys } from "@/lib/customer-segments";
import { fetchProdutosJuntos } from "@/lib/faturamentoApi";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { useSellerScope } from "@/lib/intelligence/useSellerScope";
import { fetchAll } from "@/pages/intelligence/shared";
import { CONTACT_ACTION, REASONS, buildRecovery, contactDetails, leadCode, outcomes, outlook, readContact, resting, type Contact, type How, type Lead, type Reason } from "../../supabase/functions/_shared/recovery";
import { contactShare } from "../../supabase/functions/_shared/sales-contact";
import { loadDeals } from "../../supabase/functions/_shared/recovery-data";

const db = supabase as any;

/** Pares de produtos do mesmo pedido, para sugerir o que oferecer. Sem o SQL dos pares, só não há sugestão. */
export function usePairs() {
  return useQuery({ queryKey: ["recovery-pairs"], staleTime: 60 * 60_000, retry: false, queryFn: () => fetchProdutosJuntos(new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10), null, 3, 500).catch(() => []) }).data || [];
}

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

  const mine = useMemo(() => (isAdmin ? contacts || [] : (contacts || []).filter((c) => c.userId === userId)), [contacts, isAdmin, userId]);
  const detail = useMemo(() => {
    if (!main.data) return { how: [], reasons: [] };
    const how = (["email", "ligacao"] as const).map((h) => ({ how: h, ...outcomes(mine.filter((c) => c.how === h), main.data.rows) })).filter((x) => x.contacted);
    const n = new Map<Reason, { n: number; value: number }>();
    for (const c of mine) if (c.how === "sem_interesse" && c.reason) { const x = n.get(c.reason) ?? { n: 0, value: 0 }; x.n++; x.value += c.value; n.set(c.reason, x); }
    return { how, reasons: [...n].map(([r, x]) => ({ label: REASONS[r][0], ...x })).sort((a, b) => b.n - a.n) };
  }, [mine, main.data]);

  /** Registra o contato sem guardar nome, e-mail nem telefone. */
  const register = async (l: Lead, how: How, reason?: Reason) => {
    const { error } = await db.from("activity_logs").insert({ user_id: userId, action: CONTACT_ACTION, details: contactDetails(l, how, reason), page: "/vendas" });
    if (error) throw error;
    await client.invalidateQueries({ queryKey: ["recovery-contacts"] });
  };
  return {
    leads, result, team, detail, rows: main.data?.rows, userId, register, isAdmin, loading: main.isLoading || log.isLoading, error: (main.error || log.error) as Error | null,
    future: main.data?.future, test: main.data?.test, enough: main.data?.enough, share: main.data?.share, failed: main.data?.failed || [],
    refresh: () => Promise.all([main.refetch(), log.refetch()]),
  };
}

/** Previsão de 30, 60 e 90 dias. Fica fora de useRecovery para não pesar no "Meu dia". */
export function useOutlook(rows: Parameters<typeof outlook>[0] | undefined, stamp: string) {
  return useQuery({ queryKey: ["recovery-outlook", stamp, rows?.length], enabled: !!rows, staleTime: 10 * 60_000, queryFn: async () => outlook(rows!) });
}
