import { useEffect, useMemo, useState } from "react";
import { CreditCard, MessageCircle, Percent, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { downloadCsv } from "@/lib/csv";
import CartResults from "@/components/CartResults";
import ReachOut from "@/components/ReachOut";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import { useTouches } from "@/hooks/useTouches";
import { pitch } from "@/lib/intelligence/pitches";
import { refusedOrder, unpaidContacts, unpaidMessage, unpaidOrders, type Bought, type SiteOrder, type UnpaidRow } from "@/lib/intelligence/unpaidOrders";
import { Empty, Kpi, Loading, brl, fetchAll, pct } from "./shared";

const db = supabase as any;

/** Pedidos feitos no site e não pagos: quem chamar agora e qual forma de pagamento mais falha. */
export default function UnpaidOrdersTab() {
  const [orders, setOrders] = useState<SiteOrder[]>([]);
  const [bought, setBought] = useState<Bought[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<UnpaidRow | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
        const [o, s] = await Promise.all([
          fetchAll<SiteOrder>((a, b) => db.from("magento_orders").select("increment_id, customer_name, customer_email, customer_phone, ship_phone, total_amount, status, order_date, payment_method, shipping_method, source_platform").gte("order_date", since).order("order_date", { ascending: false }).order("id").range(a, b)),
          fetchAll<any>((a, b) => db.from("sales_orders").select("customer_email, customer_phone, data_pedido, valor_faturavel").eq("is_faturavel", true).gte("data_pedido", since).order("data_pedido", { ascending: false }).order("id").range(a, b), 40000),
        ]);
        if (alive) { setOrders(o); setBought(s.map((x) => ({ email: x.customer_email, phone: x.customer_phone, day: String(x.data_pedido).slice(0, 10), value: Number(x.valor_faturavel) || 0 }))); }
      } catch (e: any) { if (alive) setError(e?.message || String(e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, []);

  const { isAdmin } = useAuth(), team = useTeam(), { touches } = useTouches(), names = useMemo(() => new Map(team.data || []), [team.data]);
  const { rows: open, methods } = useMemo(() => unpaidOrders(orders, bought), [orders, bought]);
  const rows = useMemo(() => open.filter((r) => !refusedOrder(r, touches || [])), [open, touches]);
  const result = useMemo(() => unpaidContacts(orders, bought, touches || [], rows), [orders, bought, touches, rows]);
  const total = methods.reduce((a, m) => a + m.orders, 0), lost = methods.reduce((a, m) => a + m.unpaid, 0);
  return (
    <div className="p-3 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-black flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /> Pedidos do site sem pagamento</h2>
          <p className="text-xs text-muted-foreground">Quem fechou o pedido no site nos últimos 30 dias e não pagou. Quem comprou depois já saiu da lista, e marketplace não entra.</p>
        </div>
        <div className="flex gap-2">{!loading && touches && orders.length > 0 && <Button size="sm" variant="outline" onClick={() => document.getElementById("resultado-pedidos")?.scrollIntoView({ behavior: "smooth" })}>Ver resultado</Button>}
        {rows.length > 0 && <Button size="sm" variant="outline" onClick={() => downloadCsv("pedidos-sem-pagamento.csv", ["Pedido", "Data", "Cliente", "Telefone", "E-mail", "Forma", "Situação", "Valor"], rows.map((r) => [r.order, r.date.slice(0, 10), r.name, r.phone, r.email, r.method, r.canceled ? "cancelado" : "pendente", r.value]))}>CSV</Button>}</div>
      </div>
      {loading ? <Loading /> : error ? <Empty>Não foi possível ler os pedidos: {error}</Empty> : orders.length === 0 ? <Empty>Nenhum pedido do Magento nos últimos 90 dias. Atualize o sistema para trazer os pedidos.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Kpi icon={CreditCard} label="Para chamar" value={rows.length} sub="últimos 30 dias" />
            <Kpi icon={Wallet} label="Valor em aberto" value={brl(rows.reduce((a, r) => a + r.value, 0))} />
            <Kpi icon={Percent} label="Não pagos" value={total ? pct((lost / total) * 100) : "—"} sub={`${lost} de ${total} pedidos em 90 dias`} />
          </div>
          {methods.length > 0 && <Card className="p-3 space-y-2 text-xs">
            <h3 className="text-sm font-black">Onde o pagamento mais falha</h3>
            {methods.map((m) => <div key={m.method} className="flex justify-between gap-3"><span className="min-w-0 break-words">{m.method} <span className="text-muted-foreground">({m.unpaid} de {m.orders} não pagos)</span></span><span className="shrink-0"><b>{pct(m.rate)}</b> · {brl(m.value)}</span></div>)}
            <p className="text-[11px] text-muted-foreground">Últimos 90 dias. Pedidos com menos de 3 dias ainda podem ser pagos e não contam aqui. Pedido cancelado conta como não pago, qualquer que seja o motivo.</p>
          </Card>}
          {rows.length === 0 ? <Empty>Ninguém para chamar: os pedidos dos últimos 30 dias foram pagos ou o cliente comprou depois.</Empty> : rows.slice(0, 80).map((r) => (
            <Card key={r.order} className="space-y-2 p-3 text-xs">
              <div><p className="text-sm font-bold break-words">{r.name} · {brl(r.value)}</p>
                <p className="text-muted-foreground">Pedido {r.order} de {new Date(r.date).toLocaleDateString("pt-BR")} · {r.method} · {r.canceled ? "cancelado" : "aguardando pagamento"}{r.tries > 1 && ` · tentou ${r.tries} vezes`}</p></div>
              {r.phone && <Button size="sm" className="h-8 gap-1 text-xs" onClick={() => setTarget(r)}><MessageCircle className="h-3.5 w-3.5" /> Chamar no WhatsApp</Button>}
              <ReachOut {...pitch.naoPago(r)} />
            </Card>))}
          {touches && <div id="resultado-pedidos" className="scroll-mt-20"><CartResults kind="pedido" rows={result.rows} contacts={result.contacts} names={names} team={isAdmin} /></div>}
          {rows.length > 80 && <p className="text-[11px] text-muted-foreground">Mostrando 80 de {rows.length}. O CSV traz todos.</p>}
        </>
      )}
      <WhatsAppSendModal analysis="nao_pago" contactEmail={target?.email} open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.name || ""} contactPhone={target?.phone || ""} defaultMessage={target ? unpaidMessage(target) : ""} onSuccess={() => setTarget(null)} />
    </div>
  );
}
