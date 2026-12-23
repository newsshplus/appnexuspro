import { useMemo, useState } from "react";
import { PackageX } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useCrossSell } from "@/hooks/useCrossSell";
import { usePortfolio } from "@/hooks/useRecovery";
import { downloadCsv } from "@/lib/csv";
import { dropped, showDay } from "@/lib/intelligence/lot9";
import { Empty, Loading, brl } from "./shared";

/** Cliente ativo que parou de levar um tipo de produto: venda que foi para outro fornecedor. */
export default function DroppedTab() {
  const { isAdmin } = useAuth(), p = usePortfolio(), items = useCrossSell(true), [show, setShow] = useState(20), list = useMemo(() => (items.data && p.rows ? dropped(items.data.rows, p.rows, !isAdmin) : null), [items.data, p.rows, isAdmin]);
  if (p.loading || items.isLoading) return <Loading />;
  if (!list) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => { void p.refresh(); void items.refetch(); }}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><PackageX className="h-5 w-5 text-primary" /> Deixou de levar</h2><p className="text-muted-foreground">Clientes que continuam comprando, mas pararam com um tipo de produto que levavam sempre. Pode ser que estejam comprando de outro fornecedor: vale perguntar.</p></div>
      {!list.length ? <Empty>Nenhum cliente ativo parou de levar um tipo de produto que comprava com frequência.</Empty> : <>
        <div className="flex flex-wrap items-center justify-between gap-2"><p>{list.length} {list.length === 1 ? "caso" : "casos"}, que somavam <b>{brl(list.reduce((a, d) => a + d.yearly, 0))}</b> no último ano em que compravam.</p><Button size="sm" variant="outline" onClick={() => downloadCsv("deixou-de-levar.csv", ["Cliente", "Telefone", "E-mail", "Vendedor", "Tipo de produto", "Último produto", "Última vez", "Intervalo de costume (dias)", "Valor no último ano"], list.map((d) => [d.person.name, d.person.phone, d.person.email, d.person.seller, d.family, d.product, showDay(d.last), d.usual, d.yearly.toFixed(2).replace(".", ",")]))}>CSV</Button></div>
        {list.slice(0, show).map((d) => <Card key={`${d.person.key}|${d.family}`} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{d.person.name || "Cliente"}</b><p>Parou de levar <b>{d.family}</b></p></div><div className="shrink-0 text-right"><b className="text-sm">{brl(d.yearly)}</b><p className="text-muted-foreground">por ano</p></div></div>
          <p>Comprou {d.times} vezes, a cada {d.usual} dias. A última foi em {showDay(d.last)}, há {d.since} dias.</p><p className="text-muted-foreground">{[`Última compra na loja em ${showDay(d.lastBuy)}${d.still.length ? ` (${d.still.join(", ")})` : ""}`, d.person.seller].filter(Boolean).join(" · ")}</p>
          <ReachOut id={`deixou-${d.person.key}-${d.family}`} person={d.person} title={`Parou de levar ${d.family}: ${brl(d.yearly)} por ano`} why={`Comprava a cada ${d.usual} dias e não leva há ${d.since}, mas continua comprando outros produtos. Último: ${d.product}.`} subject={`Ainda precisa de ${d.family}?`} body={`Notei que faz um tempo que você não pede este produto com a gente: ${d.product}.\n\nMudou a necessidade, ou houve algo no preço, no prazo ou no produto que eu possa resolver? Se ainda usa, me diga a quantidade que eu preparo um orçamento.`} /></Card>)}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Só entra quem levou o mesmo tipo em 3 datas ou mais, está sem levar há 90 dias ou mais e bem além do intervalo de costume, e depois disso já comprou outras coisas pelo menos 2 vezes. O tipo é lido do nome do produto.</p>
    </div>);
}
