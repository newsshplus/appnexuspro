import ContactTimeHint from "@/components/ContactTimeHint";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Loader2, Search } from "lucide-react";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import { nextActions, type NextAction } from "@/lib/next-action";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { detectKind, digitsOnly, groupOrders, phoneLikePattern, phoneTail, samePhone, type OrderGroup } from "@/lib/customer360";

const db = supabase as any;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString("pt-BR") : "—");

type Data = {
  title: string; phones: string[];
  orders: OrderGroup[]; spent: number;
  convs: any[]; calls: any[]; summaries: Record<string, any>;
  carts: any[]; waitlist: any[]; quotes: any[]; surveys: any[]; notes: any[];
};

/** Ficha 360º: tudo o que o sistema sabe de um cliente (WhatsApp, chamadas, pedidos, carrinhos, lista de espera). Só leitura. */
export default function Customer360Panel({ initialQuery = "" }: { initialQuery?: string }) {
  const [q, setQ] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [target, setTarget] = useState<NextAction | null>(null);
  const [notFound, setNotFound] = useState(false);

  const search = async (override?: string) => {
    const term = (override ?? q).trim();
    if (term.length < 3) return;
    setLoading(true); setNotFound(false); setData(null);
    try {
      const kind = detectKind(term);
      const pat = kind === "phone" ? phoneLikePattern(term) : "";
      // 1) pedidos
      let oq = db.from("sales_orders").select("numero_pedido,data_pedido,status,status_class,is_faturavel,valor_faturavel,valor_sem_frete,categoria,canal,vendedora,sku,descricao,quantidade,nome_cliente,cliente,customer_email,customer_phone").order("data_pedido", { ascending: false }).limit(300);
      if (kind === "email") oq = oq.ilike("customer_email", term);
      else if (kind === "phone") oq = oq.ilike("customer_phone", pat);
      else oq = oq.or(`nome_cliente.ilike.%${term.replace(/[%,()]/g, " ")}%,cliente.ilike.%${term.replace(/[%,()]/g, " ")}%`);
      const orders = ((await oq).data || []).filter((r: any) => kind !== "phone" || samePhone(r.customer_phone, term));
      // 2) conversas
      let cq = db.from("whatsapp_conversations").select("id,contact_name,contact_phone,status,unread_count,last_message_at,last_message_preview").order("last_message_at", { ascending: false }).limit(20);
      if (kind === "phone") cq = cq.ilike("contact_phone", `%${phoneTail(term)}`);
      else if (kind === "name") cq = cq.ilike("contact_name", `%${term.replace(/[%,()]/g, " ")}%`);
      const convs = kind === "email" ? [] : ((await cq).data || []);
      // telefones conhecidos do cliente (a partir de pedidos/conversas) para achar chamadas e espera
      const phoneSet = new Map<string, string>();
      const add = (p: unknown) => { const t = phoneTail(p); if (t.length === 8) phoneSet.set(t, digitsOnly(p)); };
      if (kind === "phone") add(term);
      orders.forEach((o: any) => add(o.customer_phone)); convs.forEach((c: any) => add(c.contact_phone));
      const phones = [...phoneSet.values()];
      const calls: any[] = []; const summaries: Record<string, any> = {}; const waitlist: any[] = []; const quotes: any[] = []; const surveys: any[] = []; let notes: any[] = [];
      for (const p of phones.slice(0, 4)) {
        const { data: cs } = await db.from("nexuspro_telephony_call_sessions").select("id,direction,remote_party,status,started_at,duration_seconds").ilike("remote_party", phoneLikePattern(p)).order("started_at", { ascending: false }).limit(20);
        (cs || []).filter((c: any) => samePhone(c.remote_party, p)).forEach((c: any) => calls.push(c));
        const { data: wl } = await db.from("whatsapp_product_waitlist").select("product_name,sku,status,created_at,contact_phone").ilike("contact_phone", `%${phoneTail(p)}`).limit(20);
        (wl || []).forEach((w: any) => waitlist.push(w));
        try {
          const { data: qs } = await db.from("pdv_orders").select("id,status,total_value,created_at,customer_phone").ilike("customer_phone", phoneLikePattern(p)).order("created_at", { ascending: false }).limit(10);
          (qs || []).filter((x: any) => samePhone(x.customer_phone, p)).forEach((x: any) => quotes.push(x));
          const { data: sv } = await db.from("whatsapp_postsale_surveys").select("order_number,rating,comment,status,sent_at").ilike("contact_phone", `%${phoneTail(p)}`).order("sent_at", { ascending: false }).limit(10);
          (sv || []).forEach((x: any) => surveys.push(x));
        } catch { /* tabelas opcionais */ }
      }
      if (calls.length) {
        const { data: ss } = await db.from("nexuspro_telephony_call_summaries").select("call_session_id,summary_text,analysis").in("call_session_id", calls.map((c) => c.id));
        (ss || []).forEach((s: any) => { summaries[s.call_session_id] = s; });
      }
      if (convs.length) {
        try { const { data: nt } = await db.from("whatsapp_conversation_notes").select("id,kind,content,created_at").in("conversation_id", convs.map((c: any) => c.id)).order("created_at", { ascending: false }).limit(8); notes = nt || []; } catch { /* tabela opcional */ }
      }
      // 3) carrinhos abandonados
      let aq = db.from("abandoned_carts").select("customer_name,customer_email,phone,total_value,recovery_status,cart_created_at,items_count").order("cart_created_at", { ascending: false }).limit(10);
      if (kind === "email") aq = aq.ilike("customer_email", term);
      else if (kind === "phone") aq = aq.ilike("phone", pat);
      else aq = aq.ilike("customer_name", `%${term.replace(/[%,()]/g, " ")}%`);
      const carts = ((await aq).data || []);

      const countable = orders.filter((o: any) => isCountableSale(o));
      const spent = countable.reduce((s: number, o: any) => s + saleValue(o), 0);
      const grouped = groupOrders(orders.map((o: any) => ({ ...o, __valor: isCountableSale(o) ? saleValue(o) : 0 })));
      const title = orders[0]?.nome_cliente || orders[0]?.cliente || convs[0]?.contact_name || carts[0]?.customer_name || term;
      if (!orders.length && !convs.length && !calls.length && !carts.length && !waitlist.length && !quotes.length) setNotFound(true);
      else setData({ title, phones, orders: grouped, spent, convs, calls, summaries, carts, waitlist, quotes, surveys, notes });
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (initialQuery.trim().length >= 3) void search(initialQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const kpi = (label: string, value: string) => (
    <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold">{value}</p></div>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-2 p-4 sm:flex-row">
          <Input placeholder="Telefone, e-mail ou nome do cliente" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void search()} />
          <Button onClick={() => void search()} disabled={loading || q.trim().length < 3}>{loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />} Buscar</Button>
        </CardContent>
      </Card>
      {notFound && <p className="text-sm text-muted-foreground">Nenhum registro encontrado para "{q}".</p>}
      {data && (
        <>
          <div>
            <h2 className="text-xl font-semibold">{data.title}</h2>
            <p className="text-sm text-muted-foreground">{data.phones.length ? data.phones.join(" · ") : "sem telefone conhecido"}</p>
            <ContactTimeHint conversationIds={data.convs.map((c) => c.id)} className="mt-1 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {kpi("Pedidos", String(data.orders.length))}
            {kpi("Faturado (regra oficial)", brl(data.spent))}
            {kpi("Ticket médio", data.orders.length ? brl(data.spent / data.orders.length) : "—")}
            {kpi("Última compra", data.orders[0] ? day(data.orders[0].data) : "—")}
            {kpi("Conversas / chamadas", `${data.convs.length} / ${data.calls.length}`)}
          </div>
          {data.phones.length > 1 ? <p className="text-xs text-muted-foreground">Esta busca juntou {data.phones.length} telefones, que podem ser de pessoas diferentes. Busque por um telefone para ver a próxima ação.</p> : (() => {
            const actions = nextActions(data);
            return (
              <Card className="border-primary/40"><CardHeader><CardTitle className="text-base">Próxima ação</CardTitle></CardHeader><CardContent className="space-y-2">
                {actions.length === 0 ? <p className="text-sm text-muted-foreground">Nada pendente com este cliente agora.</p> : actions.map((a) => (
                  <div key={a.title} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"><div className="min-w-0"><p className="font-semibold">{a.title}</p><p className="text-xs text-muted-foreground">{a.why}</p></div>
                    {a.message && data.phones[0] && <Button size="sm" variant="outline" className="shrink-0" onClick={() => setTarget(a)}>Chamar</Button>}</div>))}
              </CardContent></Card>);
          })()}
          <Card><CardHeader><CardTitle className="text-base">Pedidos</CardTitle></CardHeader><CardContent className="space-y-2">
            {data.orders.length === 0 ? <p className="text-sm text-muted-foreground">Sem pedidos.</p> : data.orders.slice(0, 30).map((o) => (
              <div key={o.numero + o.data} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
                <span>#{o.numero} · {day(o.data)} · {o.canal || "—"} · {o.vendedora || "sem vendedor"}</span>
                <span className="flex items-center gap-2"><Badge variant="outline">{o.status}</Badge><strong>{brl(o.valor)}</strong></span>
              </div>))}
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">WhatsApp</CardTitle></CardHeader><CardContent className="space-y-2">
            {data.convs.length === 0 ? <p className="text-sm text-muted-foreground">Sem conversas.</p> : data.convs.map((c) => (
              <div key={c.id} className="rounded-md border p-2 text-sm"><div className="flex justify-between gap-2"><span className="font-medium">{c.contact_name || c.contact_phone}</span><span className="text-xs text-muted-foreground">{day(c.last_message_at)} · {c.status}</span></div><p className="text-muted-foreground">{c.last_message_preview}</p></div>))}
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Chamadas</CardTitle></CardHeader><CardContent className="space-y-2">
            {data.calls.length === 0 ? <p className="text-sm text-muted-foreground">Sem chamadas registradas.</p> : data.calls.map((c) => {
              const s = data.summaries[c.id];
              return (
                <div key={c.id} className="rounded-md border p-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span>{c.direction === "inbound" ? "Recebida" : "Efetuada"} · {new Date(c.started_at).toLocaleString("pt-BR")} · {c.duration_seconds ?? 0}s</span>
                    {s?.analysis && <span className="flex gap-1"><Badge variant={s.analysis.client_hostile ? "destructive" : "secondary"}>Cliente: {s.analysis.client_tone || "—"}</Badge><Badge variant="secondary">Vendedor: {s.analysis.seller_tone || "—"}</Badge></span>}</div>
                  {s?.summary_text && <p className="mt-1 text-muted-foreground">{s.summary_text}</p>}
                </div>);
            })}
          </CardContent></Card>
          {data.notes.length > 0 && (
            <Card><CardHeader><CardTitle className="text-base">Notas privadas e resumos</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
              {data.notes.map((n) => <div key={n.id} className="rounded-md border p-2"><p className="text-[11px] text-muted-foreground">{day(n.created_at)}</p><p className="whitespace-pre-wrap">{n.content}</p></div>)}
            </CardContent></Card>
          )}
          {(data.quotes.length > 0 || data.surveys.length > 0) && (
            <Card><CardHeader><CardTitle className="text-base">Propostas e avaliações</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
              {data.quotes.map((x) => <div key={x.id} className="flex justify-between rounded-md border p-2"><span>Proposta PDV · {day(x.created_at)}</span><span><Badge variant="outline">{x.status}</Badge> <strong>{brl(Number(x.total_value) || 0)}</strong></span></div>)}
              {data.surveys.map((x, i) => <div key={i} className="rounded-md border p-2"><div className="flex justify-between"><span>Pós-venda · pedido {x.order_number} · {day(x.sent_at)}</span>{x.rating != null ? <Badge variant={x.rating <= 3 ? "destructive" : "secondary"}>{x.rating}/5</Badge> : <Badge variant="outline">sem resposta</Badge>}</div>{x.comment && <p className="mt-1 text-muted-foreground">"{x.comment}"</p>}</div>)}
            </CardContent></Card>
          )}
          {(data.carts.length > 0 || data.waitlist.length > 0) && (
            <Card><CardHeader><CardTitle className="text-base">Oportunidades em aberto</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
              {data.carts.map((c, i) => <div key={i} className="flex justify-between rounded-md border p-2"><span>Carrinho abandonado · {day(c.cart_created_at)} · {c.items_count ?? "?"} itens</span><span><Badge variant="outline">{c.recovery_status || "aberto"}</Badge> <strong>{brl(Number(c.total_value) || 0)}</strong></span></div>)}
              {data.waitlist.map((w, i) => <div key={i} className="flex justify-between rounded-md border p-2"><span>Esperando produto: {w.product_name || w.sku}</span><Badge variant={w.status === "waiting" ? "destructive" : "secondary"}>{w.status === "waiting" ? "aguardando" : w.status === "notified" ? "avisado" : "cancelado"}</Badge></div>)}
            </CardContent></Card>
          )}
        </>
      )}
      <WhatsAppSendModal open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={data?.title || ""} contactPhone={data?.phones[0] || ""} defaultMessage={target?.message || ""} onSuccess={() => setTarget(null)} />
    </div>
  );
}
