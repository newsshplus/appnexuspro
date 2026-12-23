import { useMemo, useState } from "react";
import { Calculator } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useQuotes, useTeam } from "@/hooks/useQuotes";
import { quotePlan } from "@/lib/intelligence/lot9";
import { Empty, Loading, brl, pct } from "./shared";

const n1 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }), money = (s: string) => Number(s.replace(/[^\d,]/g, "").replace(",", ".")) || 0;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Fim do mês; nos últimos 5 dias, já sugere o fim do mês seguinte. */
const suggested = () => { const t = new Date(), end = new Date(t.getFullYear(), t.getMonth() + 1, 0); return iso(end.getDate() - t.getDate() < 5 ? new Date(t.getFullYear(), t.getMonth() + 2, 0) : end); };
/** Transforma um valor desejado em quantidade de orçamentos por dia, com os números da própria pessoa. */
export default function QuotePlanTab() {
  const { isAdmin } = useAuth(), q = useQuotes(), team = useTeam(), [value, setValue] = useState("50.000"), [until, setUntil] = useState(suggested), [who, setWho] = useState(""), target = money(value);
  const list = useMemo(() => (q.deals || []).filter((d) => !who || d.quote.seller_id === who), [q.deals, who]), r = useMemo(() => quotePlan(list, target, until), [list, target, until]);
  if (q.loading) return <Loading />;
  if (q.error) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler os orçamentos agora. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Calculator className="h-5 w-5 text-primary" /> Quantos orçamentos fazer</h2><p className="text-muted-foreground">Diga quanto quer vender pelo PDV e até quando. A conta usa a conversão e o valor médio {isAdmin ? "da equipe ou de cada pessoa" : "dos seus orçamentos"} nos últimos 6 meses.</p></div>
      <Card className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3"><label>Quero vender (R$)<Input className="h-9" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></label><label>Até<Input type="date" className="h-9" value={until} min={iso(new Date())} onChange={(e) => e.target.value && setUntil(e.target.value)} /></label>
        {isAdmin && <label className="col-span-2 sm:col-span-1">Vendedor<select className="block h-9 w-full rounded-md border bg-background px-2" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Equipe toda</option>{(team.data || []).map(([u, n]) => <option key={u} value={u}>{n}</option>)}</select></label>}</Card>
      {!r ? <Empty>{!target ? "Digite quanto quer vender." : until < iso(new Date()) ? "Escolha uma data a partir de hoje." : "São precisos pelo menos 20 orçamentos encerrados e 5 pagos nos últimos 6 meses para fazer a conta."}</Empty> : <>
        <p className="max-w-2xl text-sm">{r.need === 0 ? <>Os orçamentos abertos já devem trazer <b>{brl(r.open)}</b>. Cuide deles antes de abrir novos.</> : <>Faça <b>{r.need.toLocaleString("pt-BR")} {r.need === 1 ? "orçamento novo" : "orçamentos novos"}</b>{r.perDay !== null && <>, cerca de <b>{n1(Math.max(r.perDay, 0.1))} por dia útil</b></>}. Hoje o ritmo é de {n1(r.pace)} por dia, que levaria a {brl(r.reach)}.</>}</p>
        {r.tight && r.need > 0 && <p className="max-w-2xl font-semibold text-amber-600">O prazo é menor que os {r.toClose} dias que um orçamento costuma levar para ser pago. Parte do que abrir agora só entra depois: priorize os que já estão abertos.</p>}
        <Card className="divide-y p-3"><p className="flex justify-between gap-2 py-1.5"><span>Orçamentos abertos devem trazer ({r.openN})</span><b>{brl(r.open)}</b></p><p className="flex justify-between gap-2 py-1.5"><span>Falta vender</span><b>{brl(r.gap)}</b></p><p className="flex justify-between gap-2 py-1.5"><span>Fecham, de cada 100</span><b>{pct(r.rate).replace("%", "")}</b></p><p className="flex justify-between gap-2 py-1.5"><span>Valor médio de cada venda</span><b>{brl(r.ticket)}</b></p><p className="flex justify-between gap-2 py-1.5"><span>Dias até pagar</span><b>{r.toClose}</b></p><p className="flex justify-between gap-2 py-1.5"><span>Dias úteis até a data</span><b>{r.workdays}</b></p></Card>
        {r.need > r.better && <p className="max-w-2xl">Se fechasse 5 a mais em cada 100, bastariam <b>{r.better.toLocaleString("pt-BR")}</b> em vez de {r.need.toLocaleString("pt-BR")}. Para isso, veja Quantas vezes insistir e Respostas que vendem.</p>}</>}
      <p className="text-muted-foreground">É uma estimativa pelo histórico, só com vendas que passaram por orçamento no PDV. O valor digitado não é salvo e não muda a sua meta, que continua em Previsão da meta. Vários orçamentos seguidos para o mesmo cliente contam como um.</p>
    </div>);
}
