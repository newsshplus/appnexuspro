import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HeartCrack } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { troubled } from "@/lib/intelligence/lot10";
import { showDay } from "@/lib/intelligence/lot9";
import { cancelQuery } from "@/lib/intelligence/queries";
import { Empty, Loading, brl, pct } from "./shared";

/** Cliente antigo que sumiu depois de um cancelamento ou devolução. */
export default function TroubleTab() {
  const p = usePortfolio(), q = useQuery(cancelQuery), [show, setShow] = useState(20), r = useMemo(() => (q.data && p.rows ? troubled(q.data, p.rows) : null), [q.data, p.rows]);
  if (p.loading || q.isLoading) return <Loading />;
  if (!r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => { void p.refresh(); void q.refetch(); }}>Tentar de novo</button></Empty></div>;
  const list = r.list;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><HeartCrack className="h-5 w-5 text-primary" /> Cliente que teve problema</h2><p className="text-muted-foreground">Já compravam, tiveram um pedido cancelado ou devolvido nos últimos 6 meses e não compraram mais. Um contato para resolver vale mais que uma oferta.</p></div>
      {r.back !== null && <p className="max-w-2xl text-sm">Na sua loja, <b>{pct(r.back)}</b> de {r.sample.toLocaleString("pt-BR")} clientes voltaram a comprar em até 90 dias depois do problema.</p>}
      {!list.length ? <Empty>Nenhum cliente antigo parou depois de um cancelamento ou devolução.</Empty> : <><p>{list.length} {list.length === 1 ? "cliente" : "clientes"}, que já tinham comprado {brl(list.reduce((a, t) => a + t.before, 0))} no último ano.</p>
        {list.slice(0, show).map((t) => <Card key={t.person.key} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{t.person.name}</b><div className="shrink-0 text-right"><b className="text-sm">{brl(t.before)}</b><p className="text-muted-foreground">antes do problema</p></div></div>
          <p>Pedido {t.order} de {brl(t.value)} {t.kind === "devolvida" ? "devolvido" : "cancelado"} (nota de {showDay(t.day)}).</p>{t.note && <p className="break-words">Observação: {t.note}</p>}<p className="text-muted-foreground">{[`${t.orders} ${t.orders === 1 ? "compra" : "compras"} antes`, t.person.seller].filter(Boolean).join(" · ")}</p>
          <ReachOut id={`problema-${t.person.key}-${t.order}`} person={t.person} title={`Resolver: pedido ${t.order} ${t.kind === "devolvida" ? "devolvido" : "cancelado"}`} why={`Já tinha comprado ${brl(t.before)} e não voltou depois de ${showDay(t.day)}.${t.note ? ` Observação: ${t.note}.` : ""} Ouvir o que houve antes de oferecer algo.`} subject={`Sobre o seu pedido ${t.order}`} body={`Seu pedido ${t.order} foi ${t.kind === "devolvida" ? "devolvido" : "cancelado"} e quero ter certeza de que ficou tudo resolvido para você.\n\nO que aconteceu? Se faltou alguma coisa da nossa parte, me conte que eu cuido disso. Se ainda precisar do produto, vejo a melhor forma de atender.`} /></Card>)}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Nota refeita em até 3 dias não conta como problema. Marketplaces ficam fora. O contato é achado pelo nome do cliente: quando há dois iguais com contatos diferentes, aparece sem contato.</p>
    </div>);
}
