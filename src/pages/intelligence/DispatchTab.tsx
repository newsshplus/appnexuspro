import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { cleanPhone } from "@/lib/customer-segments";
import { dispatch, type FreightRow, type SentOrder } from "@/lib/intelligence/lot9";
import { dayAgo } from "@/lib/intelligence/queries";
import { MARKETPLACE } from "../../../supabase/functions/_shared/recovery";
import { Empty, Loading, brl, brl2, fetchAll, pct } from "./shared";

const db = supabase as any, DAYS = 180, n1 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }), days = (n: number) => `${n1(n)} ${n === 1 ? "dia útil" : "dias úteis"}`, monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
/** Pedido pago que passou do prazo de costume sem frete emitido: avisar antes que o cliente reclame ou cancele. */
export default function DispatchTab() {
  const [show, setShow] = useState(20), q = useQuery({ queryKey: ["dispatch", DAYS], staleTime: 5 * 60_000, retry: false, queryFn: async () => { const from = dayAgo(DAYS); const [orders, freight] = await Promise.all([
    fetchAll<SentOrder>((a, b) => db.from("magento_orders").select("increment_id,customer_name,customer_email,customer_phone,ship_phone,order_date,status,total_amount,shipping_method,payment_method,source_platform").gte("order_date", from).order("order_date", { ascending: false }).order("id").range(a, b)),
    fetchAll<FreightRow>((a, b) => db.from("freight_records").select("numero_pedido_magento,data_emissao,transportadora").not("numero_pedido_magento", "is", null).gte("data_emissao", from).order("data_emissao", { ascending: false }).order("id").range(a, b)) ]); return { orders, freight, newest: freight[0]?.data_emissao?.slice(0, 10) || "" }; } });
  const r = useMemo(() => (q.data ? dispatch(q.data.orders, q.data.freight) : null), [q.data]), top = r ? Math.max(1, ...r.months.map((m) => m.days)) : 1;
  if (q.isLoading) return <Loading />;
  if (!r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler os pedidos e os fretes agora. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Empty></div>;
  const stale = !q.data!.newest || Date.now() - Date.parse(q.data!.newest) > 5 * 86400_000;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Truck className="h-5 w-5 text-primary" /> Despacho parado</h2><p className="text-muted-foreground">Pedidos pagos do Magento que passaram do prazo de costume da loja e ainda não têm frete emitido em Transportadoras.</p></div>
      {stale && <p className="font-semibold text-amber-600">{q.data!.newest ? `O último frete lançado é de ${q.data!.newest.split("-").reverse().join("/")}.` : "Não há fretes lançados com o número do pedido do Magento."} Se a planilha de Transportadoras estiver atrasada, pedidos já enviados aparecem aqui como parados.</p>}
      {r.usual !== null ? <p className="max-w-2xl text-sm">A loja costuma despachar {r.usual === 0 ? <b>no mesmo dia</b> : <>em <b>{days(r.usual)}</b></>}, e 8 em cada 10 pedidos saem em até <b>{days(r.slow)}</b>.{r.slow !== 2 && ` ${pct(r.onTime!)} saem em até 2.`}</p> : <p className="max-w-2xl text-sm">Só {r.measured} pedidos têm frete ligado, pouco para medir o prazo da loja. A lista usa 3 dias úteis.</p>}
      {r.months.length > 1 && <Card className="space-y-2 p-3"><b className="text-sm">Dias úteis até despachar, por mês do pedido</b>{r.months.map((m) => <div key={m.month}><p className="flex justify-between"><span>{monthName(m.month)} <span className="text-muted-foreground">({m.n} pedidos)</span></span><b>{n1(m.days)}</b></p><div className="mt-1 h-1.5 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${(m.days / top) * 100}%` }} /></div></div>)}</Card>}
      {!r.waiting.length ? <Empty>Nenhum pedido pago passou do prazo de costume sem frete emitido.</Empty> : <><h3 className="text-sm font-black">{r.waiting.length} {r.waiting.length === 1 ? "pedido parado" : "pedidos parados"}, somando {brl(r.value)}</h3>
        {r.waiting.slice(0, show).map(({ order: o, days: d, channel }) => { const email = (o.customer_email || "").trim(), market = channel !== "Site" || MARKETPLACE.test(email); return <Card key={o.increment_id} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{o.customer_name || "Cliente"}</b><p className="text-muted-foreground">Pedido {o.increment_id} · {new Date(o.order_date).toLocaleDateString("pt-BR")} · {channel}</p></div><div className="shrink-0 text-right"><b className="text-sm">{brl2(o.total_amount)}</b><p className="font-semibold text-rose-600">há {days(d)}</p></div></div>
          {market ? <p className="text-muted-foreground">Fale com este cliente pela plataforma. O atraso conta para a reputação da loja nela.</p> : <ReachOut id={`despacho-${o.increment_id}`} person={{ name: o.customer_name || "", phone: cleanPhone(o.customer_phone) || cleanPhone(o.ship_phone), email }} title={`Pedido ${o.increment_id} sem despacho há ${days(d)}`} why={`Valor de ${brl2(o.total_amount)}. Confirmar com a expedição o que falta e avisar o cliente com uma data certa.`} subject={`Sobre o seu pedido ${o.increment_id}`} body={`Estou acompanhando o seu pedido ${o.increment_id} e vi que ele está demorando mais que o normal para sair.\n\nEstou confirmando com a nossa expedição e volto com a data de envio. Se tiver urgência ou preferir outra solução, me diga.`} />}</Card>; })}
        {r.waiting.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({r.waiting.length - show})</Button>}</>}
      <p className="text-muted-foreground">Conta da data do pedido, porque o Magento não informa aqui a data do pagamento: boleto pago depois parece mais lento do que foi. Feriados contam como dia útil. Retirada na loja fica fora. Confira com a expedição antes de avisar o cliente.</p>
    </div>);
}
