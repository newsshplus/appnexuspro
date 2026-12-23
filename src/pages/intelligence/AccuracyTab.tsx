import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { clientTrials, closingTrials, judge, nextMonthTrials, productTrials, type Judged, type Miss, type Verdict } from "@/lib/intelligence/accuracy";
import { companyForecast, monthOutlook } from "@/lib/intelligence/companyForecast";
import { dailySalesQuery, seasonQuery } from "@/lib/intelligence/queries";
import { Loading, brl, pct } from "./shared";

const MARK: Record<Verdict, [string, string]> = { confie: ["Pode confiar", "border-emerald-500/40 text-emerald-600"], margem: ["Use com folga", "border-amber-500/40 text-amber-600"], nao: ["Não decida só por ela", "border-rose-500/40 text-rose-600"], pouco: ["Poucos dados", "text-muted-foreground"] };
const mm = (k: string) => new Date(Number(k.slice(0, 4)), Number(k.slice(5)) - 1, 1).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(".", ""), units = (v: number) => Math.round(v).toLocaleString("pt-BR");
function Box({ title, verdict, children, onOpen }: { title: string; verdict: Verdict; children: ReactNode; onOpen: () => void }) {
  return <Card className="space-y-2 p-3 sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black">{title}</h3><span className={`rounded-full border px-2 py-0.5 font-semibold ${MARK[verdict][1]}`}>{MARK[verdict][0]}</span></div>{children}<Button size="sm" variant="outline" className="h-8" onClick={onOpen}>Abrir a previsão</Button></Card>;
}
const versus = (error: number, simple: number) => (error < simple * 0.9 ? `Repetir o último mês fechado erraria ${pct(simple)}.` : error > simple * 1.1 ? `Repetir o último mês fechado erraria menos: ${pct(simple)}.` : `Repetir o último mês fechado erraria quase o mesmo: ${pct(simple)}.`);

function Money({ title, j, now, onOpen, children }: { title: string; j: Judged | null; now: { label: string; value: number; floor?: number } | null; onOpen: () => void; children?: ReactNode }) {
  const [all, setAll] = useState(false);
  if (!j) return <Box title={title} verdict="pouco" onOpen={onOpen}>{children}<p>Faltam meses de venda para testar.</p></Box>;
  const top = Math.max(...j.trials.flatMap((t) => [t.said, t.real])), list = all ? j.trials : j.trials.slice(-6), few = j.trials.length < 3;
  return <Box title={title} verdict={j.verdict} onOpen={onOpen}>{children}
    <p>Errou <b>{pct(j.error)}</b> em média, em {j.trials.length} {j.trials.length === 1 ? "mês" : "meses"}. {versus(j.error, j.simpleError)}</p>
    <p>O resultado caiu dentro da faixa prevista em {j.inside} de {j.trials.length}.</p>
    {j.side && <p className="font-semibold text-amber-600">Costuma prever {pct(Math.abs(j.bias))} a {j.side} do que a loja vende.</p>}
    {now && !few && <p className="rounded-lg bg-muted/40 p-2">Para {now.label}, ela diz {brl(now.value)}. Pelo que já errou, espere entre <b>{brl(Math.max(now.floor || 0, now.value * j.ratio[0]))}</b> e <b>{brl(Math.max(now.floor || 0, now.value * j.ratio[1]))}</b>.</p>}
    <div className="space-y-2 pt-1">{list.map((t) => <div key={t.month}><p className="flex justify-between gap-2"><span><b>{mm(t.month)}</b>: previu {brl(t.said)}, vendeu {brl(t.real)}</span><span className="shrink-0">{t.said >= t.real ? "+" : "-"}{pct((Math.abs(t.said - t.real) / t.real) * 100)}</span></p><div className="mt-0.5 h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-muted-foreground/50" style={{ width: `${(t.said / top) * 100}%` }} /></div><div className="mt-0.5 h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary" style={{ width: `${(t.real / top) * 100}%` }} /></div></div>)}<p className="text-muted-foreground">Barra cinza: previsto. Barra dourada: vendido.</p></div>
    {j.trials.length > 6 && <button type="button" className="mr-3 underline" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : "Ver todos os meses"}</button>}</Box>;
}
const Misses = ({ title, list }: { title: string; list: Miss[] }) => (list.length ? <div><b>{title}</b>{list.map((m) => <p key={m.sku} className="flex justify-between gap-2 border-t py-1.5"><span className="min-w-0 break-words">{m.name}</span><span className="shrink-0">previu {units(m.said)}, vendeu <b>{units(m.real)}</b></span></p>)}</div> : null);

/** Refaz as previsões do sistema em datas passadas e mostra em quais dá para confiar. */
export default function AccuracyTab({ open }: { open: (v: string) => void }) {
  const daily = useQuery(dailySalesQuery), season = useQuery(seasonQuery), p = usePortfolio(), [day, setDay] = useState(10);
  const close = useMemo(() => (daily.data ? judge(closingTrials(daily.data, day)) : null), [daily.data, day]), next = useMemo(() => (daily.data ? judge(nextMonthTrials(daily.data)) : null), [daily.data]), prod = useMemo(() => (season.data ? productTrials(season.data) : null), [season.data]), cli = useMemo(() => (p.rows ? clientTrials(p.rows) : null), [p.rows]);
  const today = useMemo(() => (daily.data ? monthOutlook(daily.data) : null), [daily.data]), coming = useMemo(() => (daily.data ? companyForecast(daily.data, new Date(), 1)?.months[0] ?? null : null), [daily.data]), done = useMemo(() => { const k = new Date().toLocaleDateString("sv-SE").slice(0, 7); return (daily.data || []).filter((s) => s.date.startsWith(k)).reduce((a, s) => a + s.value, 0); }, [daily.data]);
  if (daily.isLoading || season.isLoading || p.loading) return <Loading />;
  const fail = (what: string, retry: () => void) => <Card role="alert" className="border-amber-500/50 p-3">Não consegui ler {what}. <button type="button" className="font-semibold underline" onClick={retry}>Tentar de novo</button></Card>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Target className="h-5 w-5 text-primary" /> O sistema acertou?</h2><p className="text-muted-foreground">Cada previsão foi refeita em datas passadas, só com as vendas até aquele dia, e comparada com o que aconteceu.</p></div>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {!daily.data ? fail("as vendas por dia", () => void daily.refetch()) : <>
          <Money title="Quanto a loja fecha no mês" j={close} now={today && { label: "este mês", value: today.value, floor: done }} onOpen={() => open("previsao")}><div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dia da previsão"><span>Prevendo no dia</span>{[5, 10, 20].map((d) => <Button key={d} size="sm" className="h-8" variant={day === d ? "default" : "outline"} aria-pressed={day === d} onClick={() => setDay(d)}>{d}</Button>)}</div></Money>
          <Money title="Quanto a loja vende no mês seguinte" j={next} now={coming && { label: mm(coming.month), value: coming.value }} onOpen={() => open("crescimento")} /></>}
        {!season.data ? fail("as vendas por produto", () => void season.refetch()) : <Box title="Quantas unidades cada produto vende" verdict={prod?.verdict ?? "pouco"} onOpen={() => open("previsao-produtos")}>{!prod ? <p>Faltam meses de venda para testar.</p> : <>
          <p>De cada 100 unidades vendidas, errou <b>{units(prod.error)}</b>, somando produto por produto. {versus(prod.error, prod.simpleError)}</p>
          <p>{prod.months.map((m) => `${mm(m.month)}: ${pct(m.error)}`).join("; ")}.</p>
          <Misses title="Venderam além do previsto em 3 meses (risco de faltar)" list={prod.under} /><Misses title="Venderam menos que o previsto em 3 meses (risco de sobrar)" list={prod.over} /></>}</Box>}
        {!p.rows ? fail("as compras dos clientes", () => void p.refresh()) : <Box title="Quem compra nas próximas 4 semanas" verdict={cli?.verdict ?? "pouco"} onOpen={() => open("semanas")}>{!cli ? <p>Ainda há poucos clientes com ritmo de compra para testar.</p> : <>
          <p>De cada 100 clientes apontados, <b>{units(cli.rate)}</b> compraram em 4 semanas. Entre os outros clientes com 3 compras ou mais, foram {units(cli.common)}.</p>
          <p>{cli.verdict === "nao" ? "A diferença pode ser acaso." : "A diferença dificilmente é acaso."} Teste em {cli.times} datas, com {units(cli.pointed)} indicações.</p><p>Previu {brl(cli.said)} e eles gastaram {brl(cli.real)}.{cli.said > 0 && cli.real < cli.said * 0.9 ? ` O selo vale para quem compra. No valor, conte com uns ${pct((cli.real / cli.said) * 100)} do que ela mostra.` : ""}</p></>}</Box>}
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-2 p-3"><span>O próximo pedido de cada cliente tem um teste próprio, com nomes e datas.</span><Button size="sm" variant="outline" className="h-8" onClick={() => open("pedidos-futuros")}>Abrir Pedidos do futuro</Button></Card>
      <p className="max-w-2xl text-muted-foreground">Pode confiar: erro de até 15% (30% por produto) e sem perder para o chute de repetir o último mês. As vendas são lidas como estão hoje: nota cancelada depois já não conta. Nada aqui muda metas.</p>
    </div>);
}
