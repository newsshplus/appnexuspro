import { useMemo, useState } from "react";
import { CalendarRange } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { nextWeeks } from "@/lib/intelligence/lot10";
import { showDay } from "@/lib/intelligence/lot9";
import { Empty, Loading, brl, pct } from "./shared";

/** Agenda de vendas futuras: quem deve comprar em cada semana, pelo próprio ritmo. */
export default function NextWeeksTab() {
  const p = usePortfolio(), [week, setWeek] = useState(1), [show, setShow] = useState(20), r = useMemo(() => (p.rows ? nextWeeks(p.rows) : null), [p.rows]);
  if (p.loading) return <Loading />;
  if (!r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => { void p.refresh(); }}>Tentar de novo</button></Empty></div>;
  const list = r.list.filter((c) => c.week === week), today = Math.floor(Date.now() / 86400_000), odds = r.hit === null ? null : r.hit / 100;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><CalendarRange className="h-5 w-5 text-primary" /> Próximas 4 semanas</h2><p className="text-muted-foreground">Clientes que devem comprar em cada semana, pelo intervalo entre as compras deles. Fale alguns dias antes e confirme preço e estoque.</p></div>
      {odds !== null && <p className="max-w-2xl text-sm">Nos últimos 6 meses, <b>{pct(r.hit!)}</b> dos clientes que esta conta apontou compraram nas 4 semanas seguintes ({r.sample.toLocaleString("pt-BR")} casos).</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[1, 2, 3, 4].map((w) => { const l = r.list.filter((c) => c.week === w), v = l.reduce((a, c) => a + c.value, 0); return <button key={w} type="button" aria-pressed={w === week} onClick={() => { setWeek(w); setShow(20); }} className={`rounded-lg border p-3 text-left ${w === week ? "border-primary bg-primary/10" : "bg-card"}`}><span className="block text-muted-foreground">{showDay(today + (w - 1) * 7 + 1).slice(0, 5)} a {showDay(today + w * 7).slice(0, 5)}</span><b className="block text-sm">{l.length} {l.length === 1 ? "cliente" : "clientes"}</b><span>{odds === null ? brl(v) : `cerca de ${brl(v * odds)}`}</span></button>; })}</div>
      {!list.length ? <Empty>Nenhum cliente com ritmo de compra deve voltar nesta semana.</Empty> : <>
        {list.slice(0, show).map((c) => <Card key={c.person.key} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{c.person.name || "Cliente"}</b><p>Deve comprar perto de <b>{showDay(c.next)}</b></p></div><div className="shrink-0 text-right"><b className="text-sm">{brl(c.value)}</b><p className="text-muted-foreground">por compra</p></div></div>
          <p className="break-words text-muted-foreground">{[`${c.orders} compras, a cada ${c.every} dias`, c.product && `último: ${c.product}`, c.person.seller].filter(Boolean).join(" · ")}</p>
          <ReachOut id={`semana-${c.person.key}-${c.next}`} person={c.person} title={`Deve comprar perto de ${showDay(c.next)}`} why={`Compra a cada ${c.every} dias, ${brl(c.value)} em média.${c.product ? ` Último produto: ${c.product}.` : ""}`} subject="Posso adiantar o seu próximo pedido?" body={`Pelo intervalo das suas últimas compras, está chegando a hora do próximo pedido${c.product ? ` (o último foi ${c.product})` : ""}.\n\nMe diga o que vai precisar e a quantidade que eu já confirmo estoque, preço e prazo para você.`} /></Card>)}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Usa clientes com 3 compras ou mais.{odds !== null && " O valor de cada semana já desconta quem não deve comprar."} Quem passou da data está em Recuperação e vendas futuras. Não muda a meta nem a previsão da empresa.</p>
    </div>);
}
