import { useMemo } from "react";
import { Medal } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useQuotes, useTeam } from "@/hooks/useQuotes";
import { specialties } from "@/lib/intelligence/lot8";
import { Empty, Loading, pct } from "./shared";

/** Para quem passar cada tipo de pedido: quem mais fecha, pelo tipo de produto. */
export default function SpecialtyTab() {
  const q = useQuotes(), team = useTeam(), list = useMemo(() => (q.deals ? specialties(q.deals, new Map(team.data || [])) : []), [q.deals, team.data]), best = list.filter((s) => s.best);
  if (q.loading) return <Loading />;
  if (q.error) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler os orçamentos agora. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Medal className="h-5 w-5 text-primary" /> Quem vende melhor o quê</h2><p className="text-muted-foreground">De cada tipo de produto orçado no PDV, quem mais fecha. Use para decidir quem atende e quem pode ensinar os outros.</p></div>
      {!list.length ? <Empty>Ainda não há tipos de produto com 15 orçamentos encerrados e dois vendedores com pelo menos 5 cada.</Empty> : <>
        <p className="text-sm">{best.length ? `Em ${best.length} de ${list.length} tipos de produto há alguém que se destaca.` : "Ninguém se destaca com folga em nenhum tipo de produto."}</p>
        <div className="grid gap-3 lg:grid-cols-2">{list.slice(0, 20).map((s) => <Card key={s.family} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="text-sm capitalize">{s.family}</b><span className="shrink-0 text-muted-foreground">time: {pct(s.rate)} de {s.n}</span></div>{s.best && <p>Passe para <b>{s.best.seller}</b>.</p>}
          {s.sellers.map((x, i) => <div key={i}><p className="flex justify-between gap-2"><span className="min-w-0 break-words">{x.seller}</span><span className="shrink-0"><b>{pct(x.rate)}</b> <span className="text-muted-foreground">({x.won} de {x.n})</span></span></p><div className="mt-1 h-1.5 rounded bg-muted"><div className={`h-full rounded ${x === s.best ? "bg-emerald-600" : "bg-primary"}`} style={{ width: `${x.rate}%` }} /></div></div>)}</Card>)}</div></>}
      <p className="text-muted-foreground">O tipo vem do item de maior valor do orçamento. Vários orçamentos seguidos para o mesmo cliente contam uma vez. A ordem desconta amostra pequena, então 3 de 5 não passa na frente de 20 de 40. Quem recebe clientes já decididos fecha mais: olhe também a origem deles.</p>
    </div>);
}
