import { useMemo, useState } from "react";
import { CalendarHeart } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { downloadCsv } from "@/lib/csv";
import { seasonal } from "@/lib/intelligence/lot8";
import { Empty, Loading, brl, pct } from "./shared";

const day = (d: number) => new Date(d * 86400_000).toLocaleDateString("pt-BR", { timeZone: "UTC" });
/** Quem compra nesta época do ano e ainda não voltou: venda futura com data. */
export default function SeasonClientsTab() {
  const { rows, loading, error, truncated, refresh } = usePortfolio(), [show, setShow] = useState(20), s = useMemo(() => (rows ? seasonal(rows) : null), [rows]);
  if (loading) return <Loading />;
  if (error || !s) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => void refresh()}>Tentar de novo</button></Empty></div>;
  const two = s.list.filter((c) => c.years === 2).length;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><CalendarHeart className="h-5 w-5 text-primary" /> Clientes da época</h2><p className="text-muted-foreground">Compraram nesta mesma época no ano passado e não compraram nos últimos 60 dias. Fale antes que procurem outro fornecedor.</p></div>
      {s.rate !== null && <p className="max-w-2xl text-sm">Na sua loja, <b>{pct(s.rate, 1)}</b> de {s.sample.toLocaleString("pt-BR")} clientes nessa situação repetiram a compra na mesma época do ano seguinte.{s.base !== null && ` Entre os outros clientes, ${pct(s.base, 1)}.${s.rate > s.base * 1.2 ? "" : " A diferença é pequena: priorize quem comprou dois anos seguidos."}`}</p>}
      {!s.list.length ? <Empty>Nenhum cliente com compra nesta época do ano passado está parado agora.</Empty> : <>
        <div className="flex flex-wrap items-center justify-between gap-2"><p>{s.list.length} {s.list.length === 1 ? "cliente" : "clientes"}{two > 0 && `, ${two} por dois anos seguidos`}.</p><Button size="sm" variant="outline" onClick={() => downloadCsv("clientes-da-epoca.csv", ["Cliente", "Telefone", "E-mail", "Vendedor", "Anos seguidos", "Valor na época", "Última compra"], s.list.map((c) => [c.name, c.phone, c.email, c.seller, c.years, c.value.toFixed(2).replace(".", ","), day(c.last)]))}>CSV</Button></div>
        {s.list.slice(0, show).map((c) => <Card key={c.key} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{c.name || "Cliente"}</b><p className="text-muted-foreground">{[c.years === 2 ? "Dois anos seguidos nesta época" : "Comprou nesta época no ano passado", `última compra em ${day(c.last)}`, c.seller].filter(Boolean).join(" · ")}</p>{c.product && <p className="break-words">Último produto: {c.product}</p>}</div><div className="shrink-0 text-right"><b className="text-sm">{brl(c.value)}</b><p className="text-muted-foreground">nesta época</p></div></div>
          <ReachOut id={`epoca-${c.key}`} person={c} title={`Compra todo ano nesta época: ${brl(c.value)}`} why={`${c.years === 2 ? "Comprou nesta época nos dois últimos anos" : "Comprou nesta época no ano passado"} e ainda não voltou.${c.product ? ` Último produto: ${c.product}.` : ""}`} subject="Vai precisar de alguma coisa este mês?" body={`No ano passado, nesta mesma época, você comprou com a gente${c.product ? ` (sua última compra foi ${c.product})` : ""}. Vai precisar de novo?\n\nMe diga o que precisa e a quantidade que eu preparo o orçamento.`} /></Card>)}
        {s.list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({s.list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Época vai de 10 dias antes a 45 dias depois da data de hoje. Quem compra o ano todo não entra: para esse, use Reposição.{s.rate === null && " Ainda não há dois anos de histórico suficientes para medir quantos repetem."}{truncated && " O histórico é grande e a parte mais antiga ficou de fora."}</p>
    </div>);
}
