import { useMemo, useState } from "react";
import { RefreshCcw } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useCrossSell } from "@/hooks/useCrossSell";
import { usePortfolio } from "@/hooks/useRecovery";
import { replaceTime } from "@/lib/intelligence/lot10";
import { showDay } from "@/lib/intelligence/lot9";
import { Empty, Loading, brl, pct } from "./shared";

/** Clientes chegando ao prazo em que outros voltaram a comprar o mesmo tipo de produto. */
export default function ReplaceTab() {
  const { isAdmin } = useAuth(), p = usePortfolio(), items = useCrossSell(true), [show, setShow] = useState(20), [only, setOnly] = useState(""), r = useMemo(() => (items.data && p.rows ? replaceTime(items.data.rows, p.rows, !isAdmin) : null), [items.data, p.rows, isAdmin]);
  if (p.loading || items.isLoading) return <Loading />;
  if (!r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora. <button type="button" className="font-semibold underline" onClick={() => { void p.refresh(); void items.refetch(); }}>Tentar de novo</button></Empty></div>;
  const rule = new Map(r.rules.map((x) => [x.family, x])), list = r.list.filter((s) => !only || s.family === only);
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><RefreshCcw className="h-5 w-5 text-primary" /> Hora de trocar</h2><p className="text-muted-foreground">De quanto em quanto tempo os clientes voltam a comprar o mesmo tipo de produto, e quem está chegando nesse prazo agora.</p></div>
      {!r.rules.length ? <Empty>Ainda não há tipos de produto com 15 clientes que compraram de novo.</Empty> : <>
        <label className="block max-w-xs">Tipo de produto<select className="block h-9 w-full rounded-md border bg-background px-2" value={only} onChange={(e) => { setOnly(e.target.value); setShow(20); }}><option value="">Todos ({r.list.length})</option>{r.rules.map((x) => <option key={x.family} value={x.family}>{x.family} ({r.list.filter((s) => s.family === x.family).length})</option>)}</select></label>
        {only && <p className="max-w-2xl text-sm">Quem troca <b>{only}</b> costuma voltar entre <b>{rule.get(only)!.from} e {rule.get(only)!.to} dias</b>. De {rule.get(only)!.sample} clientes, {pct(rule.get(only)!.rate, 1)} compraram de novo dentro do prazo.</p>}
        {!list.length ? <Empty>Ninguém está no prazo de troca agora.</Empty> : list.slice(0, show).map((s) => { const x = rule.get(s.family)!; return <Card key={`${s.person.key}|${s.family}`} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{s.person.name || "Cliente"}</b><p className="break-words">{s.product}</p></div><div className="shrink-0 text-right"><b className="text-sm">{brl(s.value)}</b><p className="text-muted-foreground">na última vez</p></div></div>
          <p>Comprou em {showDay(s.last)}, há {s.since} dias. A troca costuma vir entre {x.from} e {x.to}, e {pct(x.rate)} voltam no prazo.</p>{s.person.seller && <p className="text-muted-foreground">{s.person.seller}</p>}
          <ReachOut id={`trocar-${s.person.key}-${s.family}`} person={s.person} title={`Hora de trocar ${s.family}`} why={`Comprou ${s.product} em ${showDay(s.last)}. Outros clientes voltam a comprar entre ${x.from} e ${x.to} dias.`} subject={`Como está o seu produto: ${s.family}`} body={`Você comprou com a gente em ${showDay(s.last)}: ${s.product}.\n\nAinda está atendendo bem? Se estiver na hora de trocar ou de ter mais um, me diga como é o uso hoje que eu separo as opções.`} /></Card>; })}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">O prazo vem dos clientes que compraram de novo; quem nunca volta não entra nele, por isso a porcentagem é o número que vale. Compras com menos de 60 dias entre si são complemento, não troca. Quem compra 3 vezes ou mais tem ritmo próprio: veja Reposição.</p>
    </div>);
}
