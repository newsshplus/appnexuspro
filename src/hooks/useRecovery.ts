import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { withCustomerKeys } from "@/lib/customer-segments";
import { fetchProdutosJuntos } from "@/lib/faturamentoApi";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { edgeErrorMessage } from "@/lib/edgeError";
import { useSellerScope } from "@/lib/intelligence/useSellerScope";
import { fetchAll } from "@/pages/intelligence/shared";
import { CONTACT_ACTION, buildRecovery, contactDetail, contactDetails, leadCode, outcomes, outlook, enoughHistory, readContact, resting, unpackModel, type Contact, type How, type ContactDetail, type Lead, type Outcome, type Reason, type Recovery } from "../../supabase/functions/_shared/recovery";
import { contactShare } from "../../supabase/functions/_shared/sales-contact";
import { loadDeals } from "../../supabase/functions/_shared/recovery-data";

const db = supabase as any;
type Outlooks = ReturnType<typeof outlook>;
interface Mine extends Recovery { failed: string[]; share: number; outlook: Outlooks; result: Outcome; detail: ContactDetail }

/** Pares de produtos do mesmo pedido, para sugerir o que oferecer. Sem o SQL dos pares, só não há sugestão. */
export function usePairs() {
  return useQuery({ queryKey: ["recovery-pairs"], staleTime: 60 * 60_000, retry: false, queryFn: () => fetchProdutosJuntos(new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10), null, 3, 500).catch(() => []) }).data || [];
}

/** Lista de recuperação de vendas, contatos já registrados e resultado. Mesma regra do aviso diário no sino. */
export function useRecovery() {
  const { userId, isAdmin, sellerName, canSee } = useSellerScope();
  const client = useQueryClient();
  // O vendedor só lê as próprias vendas, e com poucas vendas não há previsão. O servidor aprende com a loja toda e devolve só o que é dele.
  const own = !isAdmin && !!sellerName;
  const server = useQuery({
    queryKey: ["recovery-mine", userId], enabled: !!userId && own, staleTime: 10 * 60_000, retry: 1,
    queryFn: async (): Promise<Mine> => { const { data, error } = await supabase.functions.invoke("recovery-list", { body: {} }); if (error) throw new Error(await edgeErrorMessage(error)); if (data?.error) throw new Error(data.error); return data; },
  });
  const main = useQuery({
    queryKey: ["recovery", userId], enabled: !!userId && !own, staleTime: 10 * 60_000,
    queryFn: async () => {
      const [{ rows: raw, truncated }, { deals, failed }] = await Promise.all([loadPurchaseRows(), loadDeals(db)]);
      const rows = withCustomerKeys(raw);
      return { rows, truncated, failed, share: contactShare(rows), ...buildRecovery(rows, deals) };
    },
  });
  const log = useQuery({
    queryKey: ["recovery-contacts", userId], enabled: !!userId && !own, staleTime: 60_000,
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
  const detail = useMemo((): ContactDetail => {
    if (!main.data) return { how: [], reasons: [] };
    return contactDetail(mine, main.data.rows);
  }, [mine, main.data]);

  /** Registra o contato sem guardar nome, e-mail nem telefone. */
  const register = async (l: Lead, how: How, reason?: Reason, until?: string) => {
    const { error } = await db.from("activity_logs").insert({ user_id: userId, action: CONTACT_ACTION, details: contactDetails(l, how, reason, until), page: "/vendas" });
    if (error) throw error;
    // Some da lista na hora; recalcular tudo no servidor a cada contato seria lento.
    if (own) client.setQueryData<Mine>(["recovery-mine", userId], (d) => d && { ...d, leads: d.leads.filter((x) => x.key !== l.key) });
    else await client.invalidateQueries({ queryKey: ["recovery-contacts"] });
  };
  if (own) return {
    leads: server.data?.leads || [], result: server.data?.result ?? null, team: [], detail: server.data?.detail ?? { how: [], reasons: [] }, rows: undefined, contacts: undefined, mine: server.data?.outlook,
    userId, register, isAdmin, loading: server.isLoading, error: server.error as Error | null,
    model: server.data?.model, truncated: false, future: server.data?.future, test: server.data?.test, enough: server.data?.enough, share: server.data?.share, failed: server.data?.failed || [], refresh: () => server.refetch() as Promise<unknown>,
  };
  return {
    leads, result, team, detail, rows: main.data?.rows, contacts, mine: undefined as Outlooks | undefined, userId, register, isAdmin, loading: main.isLoading || log.isLoading, error: (main.error || log.error) as Error | null,
    model: main.data?.model, truncated: main.data?.truncated, future: main.data?.future, test: main.data?.test, enough: main.data?.enough, share: main.data?.share, failed: main.data?.failed || [],
    refresh: () => Promise.all([main.refetch(), log.refetch()]) as Promise<unknown>,
  };
}

/** Pedidos da carteira que a pessoa pode ver e a chance de cada cliente comprar, aprendida com a loja inteira. */
export function usePortfolio() {
  const { userId, isAdmin, sellerName } = useSellerScope(), own = !isAdmin && !!sellerName, rec = useRecovery();
  const mine = useQuery({ queryKey: ["purchase-rows", userId], enabled: !!userId && own, staleTime: 10 * 60_000, queryFn: async () => { const r = await loadPurchaseRows(); return { rows: withCustomerKeys(r.rows), truncated: r.truncated }; } });
  const rows = own ? mine.data?.rows : rec.rows, packed = rec.model;
  const model = useMemo(() => { const m = packed && unpackModel(packed); return m && enoughHistory(m) ? m : null; }, [packed]);
  return { rows, model, truncated: !!(own ? mine.data?.truncated : rec.truncated), loading: own ? mine.isLoading : rec.loading, error: (own ? mine.error : rows ? null : rec.error) as Error | null, refresh: () => Promise.all([own ? mine.refetch() : null, rec.refresh()]) as Promise<unknown>, recovery: rec };
}

/** Previsão de 30, 60 e 90 dias. Fica fora de useRecovery para não pesar no "Meu dia". */
export function useOutlook(rows: Parameters<typeof outlook>[0] | undefined, stamp: string) {
  return useQuery({ queryKey: ["recovery-outlook", stamp, rows?.length], enabled: !!rows, staleTime: 10 * 60_000, queryFn: async () => outlook(rows!) });
}
