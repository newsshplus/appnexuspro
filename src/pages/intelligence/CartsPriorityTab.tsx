import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Flame, MessageCircle, RefreshCw, Send, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { toast } from "sonner";
import { scoreCart, type CartScore } from "@/lib/intelligence/cartScore";
import { cartRecoveryMessage } from "@/lib/intelligence/messages";
import SalesRotation from "@/components/SalesRotation";
import { useDeadlines } from "@/hooks/useRotation";
import type { Deadline } from "../../../supabase/functions/_shared/cart-pass";
import CartProducts from "@/components/CartProducts";
import CartSplit from "@/components/CartSplit";
import CartResults from "@/components/CartResults";
import ReachOut from "@/components/ReachOut";
import { useQuery } from "@tanstack/react-query";
import { cartNews, newsText } from "@/lib/intelligence/cartProducts";
import { catalogQuery } from "@/lib/intelligence/queries";
import { useTeam } from "@/hooks/useQuotes";
import { useTouches } from "@/hooks/useTouches";
import { cleanPhone } from "@/lib/customer-segments";
import { cartContacts } from "@/lib/intelligence/cartResults";
import { pitch } from "@/lib/intelligence/pitches";
import { Empty, Kpi, Loading, brl, fetchAll } from "./shared";

interface Cart {
  id: string; magento_quote_id: string; customer_name: string | null; customer_email: string | null; phone: string | null;
  total_value: number | null; items: any[] | null; updated_at: string | null; is_returning: boolean | null;
  checkout_step: string | null; coupon_code: string | null; recovered_at: string | null; recovered_value: number | null;
  assigned_seller_id: string | null; source_type: string | null;
}
const DAY = 86400000, SHOW = 60;
const itemsOf = (c: Cart) => (c.items || []).map((i: any) => `${i.qty || 1}x ${i.name}`).join(", ");
/** Prazo do carrinho sorteado, em horário de Brasília. */
export function deadlineText(d: Deadline, now = Date.now()): string {
  if (d.due === null) return `Já passou por ${d.people} ${d.people === 1 ? "pessoa" : "pessoas"} sem contato. Espera a decisão do administrador.`;
  return d.due <= now ? "O prazo venceu: passa para outra pessoa na próxima atualização." : `Sem contato, passa para outra pessoa a partir de ${new Date(d.due).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`;
}
interface Ranked extends Cart { s: CartScore; contactedAt: number | null }

const TONE = { quente: "bg-rose-500/15 text-rose-600", morno: "bg-amber-500/15 text-amber-600", frio: "bg-muted text-muted-foreground" } as const;

/** #2 — Carrinhos abandonados priorizados por nota, com e-mail, ligação ou WhatsApp enviados pela pessoa e o resultado de cada contato. */
export default function CartsPriorityTab() {
  const { user, isAdmin } = useAuth();
  const [carts, setCarts] = useState<Cart[]>([]);
  const [log, setLog] = useState<{ cart_id: string; sent_at: string; user_id: string; channel?: string }[]>([]);
  const team = useTeam(), { touches } = useTouches();
  const [template, setTemplate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mine, setMine] = useState(!isAdmin);
  const [rota, setRota] = useState(false), [byProduct, setByProduct] = useState(false), [only, setOnly] = useState<{ name: string; ids: string[] } | null>(null);
  const [target, setTarget] = useState<Ranked | null>(null);

  const load = useCallback(async () => {
    setLoading(startLoading());
    try {
      const since = new Date(Date.now() - 60 * DAY).toISOString();
      const [c, l, t] = await Promise.all([
        fetchAll((a, b) => (supabase as any).from("abandoned_carts")
          .select("id, magento_quote_id, customer_name, customer_email, phone, total_value, items, updated_at, is_returning, checkout_step, coupon_code, recovered_at, recovered_value, assigned_seller_id, source_type")
          .gte("updated_at", since).eq("source_type", "quote").order("updated_at", { ascending: false }).range(a, b), 5000),
        (supabase as any).from("cart_recovery_log").select("cart_id, sent_at, user_id, channel").gte("sent_at", since).limit(5000).then((r: any) => { if (r.error) throw r.error; return r.data || []; }),
        (supabase as any).from("abandoned_cart_triggers").select("message_template").eq("is_active", true).limit(1).maybeSingle().then((r: any) => r.data?.message_template || null),
      ]);
      setCarts(c); setLog(l); setTemplate(t);
    } catch (e: any) { toast.error("Erro ao carregar carrinhos: " + (e?.message || e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const deadlines = useDeadlines(), back = deadlines.data?.back, again = deadlines.refetch;
  useOnDataChanged(useCallback(() => { void load(); void again(); }, [load, again]));

  const names = useMemo(() => new Map(team.data || []), [team.data]);
  const { contacts, refused, rows } = useMemo(() => cartContacts(carts, touches || [], log), [log, touches, carts]);
  const lastContact = useMemo(() => { const m = new Map<string, number>(); contacts.forEach((x) => m.set(x.cartId, Math.max(m.get(x.cartId) || 0, x.at))); return m; }, [contacts]);

  const open = useMemo<Ranked[]>(() => carts
    .filter((c) => !c.recovered_at && !refused.has(c.id) && Date.now() - Date.parse(c.updated_at || "") <= 30 * DAY)
    .filter((c) => !mine || c.assigned_seller_id === user?.id)
    .map((c) => {
      const contactedAt = lastContact.get(c.id) ?? null;
      return { ...c, contactedAt, s: scoreCart(c, new Date(), contactedAt === null ? null : (Date.now() - contactedAt) / 3600000) };
    })
    .sort((a, b) => b.s.score - a.s.score), [carts, lastContact, refused, mine, user?.id]);

  const result = useMemo(() => {
    const own = mine ? contacts.filter((x) => x.userId === user?.id) : contacts, touched = new Set(own.map((x) => x.cartId)), others = new Set(contacts.map((x) => x.cartId));
    return { rows: rows.filter((c) => !mine || touched.has(c.id) || (c.owner === user?.id && !others.has(c.id))), contacts: own };
  }, [rows, contacts, mine, user?.id]);
  // Sem preço e estoque a lista continua valendo, só não mostra o que mudou.
  const site = useQuery(catalogQuery).data, news = useMemo(() => new Map(open.map((c) => [c.id, cartNews(c.items, site, back, c.updated_at)])), [open, site, back]), cheaper = useMemo(() => open.filter((c) => { const n = news.get(c.id); return (n?.drops.length || n?.back.length) && !n.out.length; }), [open, news]);
  const shown = only ? open.filter((c) => only.ids.includes(c.id)) : open;
  const waiting = open.filter((c) => !c.contactedAt);
  // Sem dono, ou com alguém que não é mais vendedor.
  const people = team.data, loose = useMemo(() => (isAdmin && people?.length ? open.filter((c) => !c.contactedAt && (!c.assigned_seller_id || !people.some(([id]) => id === c.assigned_seller_id))).map((c) => ({ id: c.id, value: Number(c.total_value) || 0, email: c.customer_email || "", owner: c.assigned_seller_id })) : []), [isAdmin, people, open]);

  const quentes = open.filter((c) => c.s.label === "quente");
  const message = target ? cartRecoveryMessage({ name: target.customer_name, items: target.items || [], template, news: newsText(cartNews(target.items, site, back, target.updated_at)) }) : "";

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><Flame className="h-5 w-5 text-primary" /> Carrinhos prioritários</h2>
          <p className="text-xs text-muted-foreground">Nota de 0 a 100 por valor, janela de tempo, recorrência, contato disponível e avanço no checkout. Fale de cima para baixo: nada é enviado sozinho.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!loading && carts.length > 0 && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => document.getElementById("resultado-carrinhos")?.scrollIntoView({ behavior: "smooth" })}>Ver resultado</Button>}
          {isAdmin && !loading && carts.length > 0 && <Button size="sm" variant={byProduct ? "default" : "outline"} className="h-8 text-xs" onClick={() => setByProduct((v) => !v)}>Produtos parados</Button>}
          {isAdmin && <Button size="sm" variant={rota ? "default" : "outline"} className="h-8 text-xs" onClick={() => setRota((v) => !v)}>Férias e sorteio</Button>}
          {isAdmin && <Button size="sm" variant={mine ? "default" : "outline"} className="h-8 text-xs" onClick={() => setMine((v) => !v)}>{mine ? "Só os meus" : "Equipe toda"}</Button>}
          <Button size="sm" variant="outline" className="h-8" onClick={load} aria-label="Atualizar"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      {isAdmin && rota && <SalesRotation team={people || []} onClose={() => setRota(false)} />}
      {isAdmin && byProduct && <CartProducts carts={carts} onPick={(p) => { setMine(false); setOnly(p); setTimeout(() => document.getElementById("lista-carrinhos")?.scrollIntoView({ behavior: "smooth" }), 50); }} />}

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <Kpi icon={Flame} label="Carrinhos quentes" value={quentes.length} sub={`${brl(quentes.reduce((a, c) => a + Number(c.total_value || 0), 0))} em jogo`} tone="text-rose-600" />
        <Kpi icon={Wallet} label="Abertos (30 dias)" value={open.length} sub={brl(open.reduce((a, c) => a + Number(c.total_value || 0), 0))} />
        <Kpi icon={Send} label="Ninguém falou ainda" value={waiting.length} sub={brl(waiting.reduce((a, c) => a + Number(c.total_value || 0), 0))} />
      </div>

      {!loading && !mine && loose.length > 0 && <CartSplit carts={loose} team={people || []} onDone={() => void load()} />}
      {loading ? <Loading /> : open.length === 0 ? <Empty>Nenhum carrinho aberto{mine ? " atribuído a você" : ""}.</Empty> : (
        <div id="lista-carrinhos" className="scroll-mt-20 space-y-2">
          {!only && cheaper.length > 0 && <p className="text-xs"><b className="text-emerald-600">{cheaper.length} {cheaper.length === 1 ? "carrinho tem" : "carrinhos têm"} novidade boa</b>: o preço caiu ou o produto voltou ao estoque. <button type="button" className="font-semibold underline" onClick={() => setOnly({ name: "preço que caiu ou produto que voltou", ids: cheaper.map((c) => c.id) })}>Começar por eles</button></p>}
          {only && <p className="text-xs">Só os carrinhos com <b>{only.name}</b>. <button type="button" className="font-semibold underline" onClick={() => setOnly(null)}>Ver todos</button></p>}
          {only && !shown.length && <Empty>Nenhum carrinho aberto nesta seleção. Quem não quis comprar já saiu da lista.</Empty>}
          {shown.slice(0, SHOW).map((c) => {
            const hrs = c.updated_at ? (Date.now() - new Date(c.updated_at).getTime()) / 3600000 : null, what = itemsOf(c), phone = cleanPhone(c.phone), n = news.get(c.id);
            return (
              <Card key={c.id} className="space-y-2 p-3 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="break-words text-sm font-bold">{c.customer_name || "Visitante"}</p><p className="break-words text-muted-foreground">{what || "Itens não informados"}</p></div>
                  <div className="shrink-0 text-right"><p className="text-sm font-black">{brl(c.total_value)}</p><Badge variant="outline" className={TONE[c.s.label]}>{c.s.score} · {c.s.label}</Badge></div>
                </div>
                <p className="text-muted-foreground">{hrs == null ? "" : `Parado há ${hrs < 48 ? `${Math.round(hrs)}h` : `${Math.round(hrs / 24)} dias`}. `}{c.s.reasons.length > 0 && `Pesou na nota: ${c.s.reasons.join(", ")}.`}{c.contactedAt && <span className="text-emerald-600"> Já contatado.</span>}</p>
                {!c.contactedAt && deadlines.data?.due[c.id] && <p className="font-semibold text-amber-600">{deadlineText(deadlines.data.due[c.id])}</p>}
                {!!n?.back.length && <p className="text-emerald-600"><b>Voltou ao estoque:</b> {n.back.join(", ")}. Já está na mensagem.</p>}
                {n?.drops.map((d) => <p key={d.name} className="text-emerald-600"><b>Ficou mais barato.</b> {d.name}: estava {brl(d.was)}, hoje {brl(d.now)}. Já está na mensagem.</p>)}
                {!!n?.out.length && <p className="text-amber-600"><b>Sem estoque no site:</b> {n.out.join(", ")}. A mensagem já diz isso; confira se há previsão ou um parecido antes de enviar.</p>}
                {phone && <Button size="sm" className="h-8 gap-1 text-xs" onClick={() => setTarget(c)}><MessageCircle className="h-3.5 w-3.5" /> Chamar no WhatsApp</Button>}
                <ReachOut {...pitch.carrinho({ id: c.magento_quote_id, name: c.customer_name || "", phone, email: (c.customer_email || "").trim(), value: Number(c.total_value) || 0, what, news: n ? newsText(n) : "" })} />
              </Card>
            );
          })}
          {shown.length > SHOW && <p className="text-[11px] text-muted-foreground">Mostrando os {SHOW} de maior nota, de {shown.length}.</p>}
        </div>
      )}

      {!loading && carts.length > 0 && <div id="resultado-carrinhos" className="scroll-mt-20"><CartResults rows={result.rows} contacts={result.contacts} names={names} team={isAdmin && !mine} /></div>}

      <WhatsAppSendModal
        analysis="carrinho" contactEmail={target?.customer_email}
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        contactName={target?.customer_name || ""}
        contactPhone={target?.phone || ""}
        defaultMessage={message}
        onSuccess={async (res) => {
          if (!target || !user) return;
          const meta = (user.user_metadata as any) || {};
          const row = {
            cart_id: target.id, magento_quote_id: target.magento_quote_id, user_id: user.id, seller_name: meta.full_name || user.email,
            customer_name: target.customer_name, customer_email: target.customer_email, phone: target.phone,
            cart_value: target.total_value || 0, priority_score: target.s.score, message, conversation_id: res?.conversation_id ?? null, inbox_id: res?.inbox_id ?? null,
          };
          const { error } = await (supabase as any).from("cart_recovery_log").insert(row);
          if (error) toast.error("Mensagem enviada, mas o contato não foi registrado."); else setLog((l) => [...l, { cart_id: target.id, sent_at: new Date().toISOString(), user_id: user.id, channel: "whatsapp" }]);
          setTarget(null);
        }}
      />
    </div>
  );
}
