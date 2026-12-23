import { useMemo, useState } from "react";
import { Boxes } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { TOGETHER, showDay, splitOrders } from "@/lib/intelligence/lot9";
import { Empty, Loading, brl } from "./shared";

/** Clientes que pedem aos poucos e pagam frete toda vez: argumento para um pedido maior. */
export default function SplitOrdersTab() {
  const p = usePortfolio(), [show, setShow] = useState(20), list = useMemo(() => (p.rows ? splitOrders(p.rows) : null), [p.rows]);
  if (p.loading) return <Loading />;
  if (!list) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => void p.refresh()}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Boxes className="h-5 w-5 text-primary" /> Compras picadas</h2><p className="text-muted-foreground">Clientes que fazem pedidos pequenos e próximos e pagam frete em cada um. Proponha juntar: ele gasta menos com envio e você fecha um pedido maior.</p></div>
      {!list.length ? <Empty>Nenhum cliente fez pedidos próximos com frete repetido nos últimos 6 meses.</Empty> : <><p>{list.length} {list.length === 1 ? "cliente" : "clientes"}, com até <b>{brl(list.reduce((a, s) => a + s.saved, 0))}</b> de frete repetido em 6 meses.</p>
        {list.slice(0, show).map((s) => <Card key={s.person.key} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{s.person.name || "Cliente"}</b><div className="shrink-0 text-right"><b className="text-sm">até {brl(s.saved)}</b><p className="text-muted-foreground">de frete a menos</p></div></div>
          <p>{s.orders} pedidos em 6 meses, um a cada {s.gap} dias, de {brl(s.ticket)} em média. Caberiam em {s.trips} {s.trips === 1 ? "envio" : "envios"}.</p><p className="text-muted-foreground">{[`Pagou ${brl(s.freight)} de frete`, `último pedido em ${showDay(s.last)}`, s.person.seller].filter(Boolean).join(" · ")}</p>
          <ReachOut id={`picadas-${s.person.key}`} person={s.person} title={`Juntar pedidos: ${s.orders} em 6 meses`} why={`Pagou ${brl(s.freight)} de frete em ${s.orders} pedidos, que caberiam em ${s.trips}. Propor um pedido programado.`} subject="Uma ideia para você gastar menos com frete" body={`Vi que você fez ${s.orders} pedidos com a gente nos últimos 6 meses, com frete em cada um.\n\nSe juntarmos o que você usa em menos envios, o gasto com frete tende a cair. Me diga o que costuma precisar no mês e as quantidades que eu calculo um pedido único para você comparar.`} /></Card>)}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Conta quem fez 4 pedidos ou mais em 6 meses, com pelo menos 2 deles a até {TOGETHER} dias de outro. O valor é o máximo possível: um envio maior pesa mais e pode ter frete mais alto. Calcule antes de prometer.</p>
    </div>);
}
