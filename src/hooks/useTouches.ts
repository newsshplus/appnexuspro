import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useCrossSell } from "@/hooks/useCrossSell";
import { useQuotes } from "@/hooks/useQuotes";
import { usePortfolio } from "@/hooks/useRecovery";
import { supabase } from "@/integrations/supabase/client";
import { readTouch, touchDetails, unify, type Known, type Motive, type Touch } from "@/lib/intelligence/contacts";
import { bulkBuyers, nextWeeks, replaceTime, troubled } from "@/lib/intelligence/lot10";
import { reopen, seasonal } from "@/lib/intelligence/lot8";
import { dropped, splitOrders } from "@/lib/intelligence/lot9";
import { pitch, type Pitch } from "@/lib/intelligence/pitches";
import { learnQuotes, portfolio, quoteChance } from "@/lib/intelligence/portfolio";
import { cancelQuery, catalogQuery } from "@/lib/intelligence/queries";
import { fetchAll } from "@/pages/intelligence/shared";
import { SOURCE_LABEL, reason as leadReason } from "@/components/RecoveryLeads";
import { CONTACT_ACTION, emailFor, type How, type Lead, type Reason } from "../../supabase/functions/_shared/recovery";

const db = supabase as any;
/** Contatos de todas as análises nos últimos 12 meses. Vendedor vê os próprios; administrador, os de todos. */
export function useTouches() {
  const { user } = useAuth(), client = useQueryClient();
  const q = useQuery({ queryKey: ["touches", user?.id], enabled: !!user, staleTime: 60_000, retry: 1, queryFn: async () => (await fetchAll<any>((a, b) => db.from("activity_logs").select("id,user_id,details,created_at").eq("action", CONTACT_ACTION).gte("created_at", new Date(Date.now() - 365 * 86400_000).toISOString()).order("created_at", { ascending: false }).order("id").range(a, b))).map(readTouch).filter((t): t is Touch => !!t) });
  /** Guarda só códigos do cliente, nunca nome, e-mail ou telefone. */
  const record = useCallback(async (p: Known, analysis: string, how: How, reason?: Reason, until?: string, lead?: Lead) => {
    const row = { user_id: user!.id, action: CONTACT_ACTION, details: touchDetails(p, analysis, how, reason, until, lead), page: "/vendas" }, { error } = await db.from("activity_logs").insert(row); if (error) throw error;
    const t = readTouch({ ...row, created_at: new Date().toISOString() }); if (t) client.setQueryData<Touch[]>(["touches", user!.id], (l) => [t, ...(l || [])]);
    void client.invalidateQueries({ queryKey: ["recovery-contacts"] });
    // A lista do vendedor é calculada no servidor: só marca como antiga, sem recalcular a cada contato.
    void client.invalidateQueries({ queryKey: ["recovery-mine"], refetchType: "none" });
  }, [user, client]);
  return { touches: q.data, loading: q.isLoading, error: q.error as Error | null, refetch: q.refetch, record };
}

/** Todos os motivos de contato de todas as análises, um cartão por cliente. */
export function useUnified() {
  const { isAdmin, sellerAssignment } = useAuth(), p = usePortfolio(), items = useCrossSell(true), quotes = useQuotes(), cat = useQuery(catalogQuery), cancels = useQuery(cancelQuery), t = useTouches(), me = sellerAssignment?.seller_name || "";
  // Cada leitura que falha tira só a sua parte, e a tela diz qual.
  const missing = [!p.rows && "vendas", !items.data && "vendas por produto", !quotes.deals && "orçamentos", !cat.data && "preço e estoque", !cancels.data && "cancelamentos", p.recovery.error && "recuperação", !t.touches && "contatos já feitos"].filter(Boolean) as string[];
  const loading = p.loading || p.recovery.loading || items.isLoading || quotes.loading || cat.isLoading || cancels.isLoading || t.loading;
  const list = useMemo(() => {
    if (loading || !p.rows || !t.touches) return null;
    const own = !isAdmin, rows = p.rows, out: Motive[] = [], add = (analysis: string, x: Pitch, value: number, seller: string, lead?: Lead, expected?: number) => out.push({ ...x, analysis, value, seller, lead, expected });
    for (const c of seasonal(rows).list) add("epoca", pitch.epoca(c), c.value, c.seller);
    for (const s of splitOrders(rows)) add("picadas", pitch.picadas(s), s.saved, s.person.seller);
    for (const c of nextWeeks(rows).list) if (c.week <= 2) add("semana", pitch.semana(c), c.value, c.person.seller);
    if (items.data) {
      for (const d of dropped(items.data.rows, rows, own)) add("deixou", pitch.deixou(d), d.yearly, d.person.seller);
      for (const b of bulkBuyers(items.data.rows, rows, own)) add("quantidade", pitch.quantidade(b), b.year, b.person.seller);
      const r = replaceTime(items.data.rows, rows, own), rule = new Map(r.rules.map((x) => [x.family, x])); for (const s of r.list) add("trocar", pitch.trocar(s, rule.get(s.family)!), s.value, s.person.seller);
    }
    if (cancels.data) for (const x of troubled(cancels.data, rows).list) add("problema", pitch.problema(x), x.before, x.person.seller);
    if (quotes.deals && cat.data) { const learned = learnQuotes(quotes.quotes || []); for (const r of reopen(quotes.deals, cat.data, rows)) { const o = r.deal.quote, total = Number(o.total_value) || 0, chance = quoteChance(learned, o); add("reabrir", pitch.reabrir(r), total, o.seller_name || "", undefined, chance === null ? undefined : chance * total); } }
    for (const l of p.recovery.leads) { const m = emailFor(l, me); add(l.source, { id: `${l.source}-${l.key}`, person: l, title: `${SOURCE_LABEL[l.source]}: ${l.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`, why: leadReason(l), subject: m.subject, body: m.body }, l.value, l.seller, l, l.expected || undefined); }
    const worth = new Map([...portfolio(rows, p.model).clients.values()].filter((c) => c.expected).map((c) => [c.key, c.expected!]));
    return unify(out, t.touches, worth);
  }, [loading, p.rows, p.model, p.recovery.leads, items.data, cancels.data, quotes.deals, quotes.quotes, cat.data, t.touches, isAdmin, me]);
  return { list, loading, missing, touches: t.touches, record: t.record, rows: p.rows, isAdmin, refresh: () => { void p.refresh(); void items.refetch(); void quotes.refetch(); void cat.refetch(); void cancels.refetch(); void t.refetch(); } };
}
