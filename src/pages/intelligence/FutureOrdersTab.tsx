import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, Download, History, PackageX, Sparkles, XCircle } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCrossSell } from "@/hooks/useCrossSell";
import { usePurchaseRows } from "@/hooks/usePurchaseRows";
import { useTouches } from "@/hooks/useTouches";
import { downloadCsv } from "@/lib/csv";
import { isOut, type SiteNow } from "@/lib/intelligence/cartProducts";
import { codesOf, restingCodes } from "@/lib/intelligence/contacts";
import { learnAt, orderText, ordersAt, scoreOf, shoppersOf, shortages, travel, type Checked, type NextOrder, type Shopper, type Trip } from "@/lib/intelligence/futureOrders";
import { knownBy, showDay } from "@/lib/intelligence/lot9";
import { catalogQuery } from "@/lib/intelligence/queries";
import { dayOf } from "../../../supabase/functions/_shared/recovery";
import { Empty, Kpi, Loading, ReadFailed, ReadPartial, brl, pct } from "./shared";

const BACK = [30, 60, 90, 120, 150, 180], many = (n: number, a: string, b: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? a : b}`, ten = (v: number) => (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: v < 0.1 ? 1 : 0 });
/** Uma viagem por vez, para a tela não travar. */
function useTrips(all: Shopper[] | null, today: number): { trips: Trip[]; done: boolean } {
  const [r, setR] = useState<{ trips: Trip[]; done: boolean }>({ trips: [], done: false });
  useEffect(() => { if (!all) return; let stop = false, i = 0; const got: Trip[] = []; setR({ trips: [], done: false }); const step = () => { if (stop) return; const t = travel(all, today - BACK[i++]); if (t) got.push(t); setR({ trips: [...got], done: i >= BACK.length }); if (i < BACK.length) setTimeout(step, 30); }; const id = setTimeout(step, 50); return () => { stop = true; clearTimeout(id); }; }, [all, today]);
  return r;
}

function Items({ o, cat }: { o: NextOrder; cat: SiteNow | null }) {
  return <ul className="divide-y rounded-md border">{o.items.map((i) => { const price = cat?.price.get(i.sku) || 0; return <li key={i.sku} className="flex items-start justify-between gap-2 p-2"><div className="min-w-0"><p className="break-words"><b>{i.qty}x</b> {i.name}</p><p className="text-muted-foreground">comprou {many(i.times, "vez", "vezes")}{cat && isOut(i.sku, cat) && <b className="text-destructive"> · sem estoque no site</b>}</p></div><div className="shrink-0 text-right">{price > 0 ? <><b>{brl(price * i.qty)}</b><p className="text-muted-foreground">hoje no site</p></> : <><b>{brl(i.value)}</b><p className="text-muted-foreground">pagou antes</p></>}</div></li>; })}</ul>;
}
const when = (o: NextOrder, today: number) => (o.on === null ? "nos próximos 30 dias" : o.on <= today ? `já está na hora: era perto de ${showDay(o.on)}` : `perto de ${showDay(o.on)}`);

function Future({ o, seller, cat, today }: { o: NextOrder; seller: string; cat: SiteNow | null; today: number }) {
  const text = orderText(o, cat);
  return (
    <Card className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{o.name || "Cliente"}</b><p className="text-muted-foreground">{[seller, when(o, today)].filter(Boolean).join(" · ")}</p></div><div className="shrink-0 text-right"><b className="text-sm">{pct(o.p * 100)}</b><p className="text-muted-foreground">de chance</p></div></div>
      <Items o={o} cat={cat} />
      <ReachOut id={`pedido-${o.key}`} person={{ name: o.name, phone: o.phone, email: o.email }} title={`Pedido provável: ${brl(o.value)}`} why={`Deve comprar ${when(o, today)}: ${o.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}.`} subject="Posso adiantar o seu próximo pedido?" body={text} /></Card>);
}

const FATE = { comprou: [CheckCircle2, "text-emerald-600"], depois: [Clock, "text-amber-600"], nunca: [XCircle, "text-destructive"] } as const;
function Past({ c, rest }: { c: Checked; rest: boolean }) {
  const [Icon, tone] = FATE[c.fate], o = c.order, text = c.fate === "comprou" ? `Comprou em ${showDay(c.day!)}: ${brl(c.spent)}${c.same ? ", com produto previsto" : ", mas outro produto"}` : c.fate === "depois" ? `Só comprou em ${showDay(c.day!)}` : "Não comprou mais desde então";
  return (
    <Card className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{o.name || "Cliente"}</b><Badge variant="secondary" className="shrink-0 text-[10px]">{pct(o.p * 100)} de chance</Badge></div>
      <p className="break-words"><span className="text-muted-foreground">O sistema diria:</span> {o.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
      <p className={`flex items-center gap-1.5 font-semibold ${tone}`}><Icon className="h-4 w-4 shrink-0" />{text}</p>
      {c.fate === "nunca" && (rest ? <p className="text-muted-foreground">Já recebeu contato há pouco tempo.</p> : <ReachOut id={`pedido-${o.key}`} person={{ name: o.name, phone: o.phone, email: o.email }} title={`Cliente que não voltou: ${brl(o.value)}`} why={`Costumava levar ${o.items.map((i) => i.name).join(", ")} e não comprou mais.`} subject="Sentimos a sua falta" body={`Faz um tempo que você não compra com a gente. Você costumava levar ${o.items.map((i) => i.name).join(", ")}.\n\nAinda usa? Se algo não saiu como esperado, me conte para eu resolver. Se precisar repor, confiro o preço e o estoque de hoje.`} />)}</Card>);
}

/** O próximo pedido de cada cliente, montado antes de ele pedir, e a prova em datas passadas. */
export default function FutureOrdersTab() {
  const items = useCrossSell(true), known = usePurchaseRows(), cat = useQuery(catalogQuery), t = useTouches(), [mode, setMode] = useState<"futuro" | "passado">("futuro"), [back, setBack] = useState(90), [only, setOnly] = useState<"" | Checked["fate"]>(""), [show, setShow] = useState(15);
  const today = dayOf(new Date(Date.now() - 3 * 3600_000).toISOString()), all = useMemo(() => (items.data ? shoppersOf(items.data.rows) : null), [items.data]);
  const orders = useMemo(() => { const m = all && learnAt(all, today); return m ? ordersAt(all!, today, m) : null; }, [all, today]);
  const { trips, done } = useTrips(all, today), score = useMemo(() => (done ? scoreOf(trips) : null), [trips, done]);
  const sellers = useMemo(() => (known.data ? knownBy(known.data.rows) : null), [known.data]), rest = useMemo(() => restingCodes(t.touches || []), [t.touches]), resting = (o: NextOrder) => codesOf(o).some((c) => rest.has(c));
  const site = cat.data ?? null, short = useMemo(() => (orders && site ? shortages(orders, site) : []), [orders, site]);
  const retry = () => { void items.refetch(); void known.refetch(); void cat.refetch(); void t.refetch(); };
  if (items.isLoading || cat.isLoading || known.isLoading || t.loading) return <Loading />;
  if (!items.data || !t.touches) return <div className="p-3 sm:p-6"><ReadFailed onRetry={retry} /></div>;
  const who = (o: NextOrder) => (sellers?.get(o.email) ?? sellers?.get(o.phone))?.seller || "", missing = [!site && "preço e estoque", !sellers && "vendedor de cada cliente"].filter(Boolean) as string[];
  const live = (orders || []).filter((o) => !resting(o)), trip = trips.find((x) => x.at === today - back), past = trip?.list.filter((c) => !only || c.fate === only) || [], lost = trip?.list.filter((c) => c.fate === "nunca") || [];
  const go = (m: typeof mode) => { setMode(m); setShow(15); };
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Sparkles className="h-5 w-5 text-primary" /> Pedidos do futuro</h2><p className="text-muted-foreground">O próximo pedido de cada cliente, montado antes de ele pedir. E a prova: volte no tempo e veja o que o sistema teria dito e o que aconteceu.</p></div>
      {missing.length > 0 && <ReadPartial parts={missing} onRetry={retry} />}
      {!orders ? <Empty>Ainda não há histórico suficiente. A conta precisa de pelo menos 8 meses de vendas por produto, com clientes que voltaram a comprar.</Empty> : <>
        <Card className="space-y-1 p-3"><b className="text-sm">Quanto dá para confiar</b>{!done ? <p className="text-muted-foreground">Conferindo com o passado da loja: {trips.length} de {BACK.length} datas...</p> : !score ? <p>Ainda há poucos casos no passado para medir o acerto. Use como sugestão.</p> : <><p>Em {many(score.trips, "data passada", "datas passadas")}, de cada 100 clientes que o sistema apontaria, <b>{ten(score.rate)} compraram em 30 dias</b>. Entre os outros clientes, {ten(score.common)}. {score.sure ? "A diferença dificilmente é acaso." : "A diferença ainda pode ser acaso: use como sugestão."}</p><p className="text-muted-foreground">Entre os que compraram, {pct(score.same * 100)} levaram ao menos um produto previsto. Valor previsto {brl(score.expected)}, vendido {brl(score.real)}.</p></>}</Card>
        <div className="grid grid-cols-2 gap-2 sm:flex"><Button size="sm" variant={mode === "futuro" ? "default" : "outline"} aria-pressed={mode === "futuro"} onClick={() => go("futuro")}><Sparkles className="mr-1 h-4 w-4" />Próximos 30 dias</Button><Button size="sm" variant={mode === "passado" ? "default" : "outline"} aria-pressed={mode === "passado"} onClick={() => go("passado")}><History className="mr-1 h-4 w-4" />Voltar no tempo</Button></div>
        {mode === "futuro" ? <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><Kpi icon={Sparkles} label="Pedidos prováveis" value={orders.length} sub={orders.length > live.length ? `${orders.length - live.length} já com contato` : "clientes com chance alta"} /><Kpi icon={CheckCircle2} label="Deve virar venda" value={brl(orders.reduce((a, o) => a + o.expected, 0))} sub="já descontada a chance" /><div className="col-span-2 sm:col-span-1 [&>*]:h-full"><Kpi icon={PackageX} label="Em risco por estoque" value={site ? brl(short.reduce((a, s) => a + s.value, 0)) : "não lido"} sub={site ? many(short.length, "produto em falta", "produtos em falta") : "preço e estoque falharam"} /></div></div>
          {short.length > 0 && <Card className="space-y-2 border-amber-500/50 p-3"><b className="text-sm">Compre antes que peçam</b><p className="text-muted-foreground">Estes produtos estão nos pedidos prováveis e o site não tem para vender.</p><ul className="divide-y">{short.slice(0, 8).map((s) => <li key={s.sku} className="flex justify-between gap-2 py-1.5"><span className="min-w-0 break-words">{s.name}</span><span className="shrink-0 text-right"><b>{brl(s.value)}</b><br /><span className="text-muted-foreground">{many(s.people, "cliente", "clientes")}</span></span></li>)}</ul></Card>}
          {!live.length ? <Empty>Nenhum pedido provável sem contato agora.</Empty> : <><Button size="sm" variant="outline" onClick={() => downloadCsv("pedidos-do-futuro.csv", ["Cliente", "Telefone", "E-mail", "Vendedor", "Chance (%)", "Quando", "Produtos", "Valor de costume"], live.map((o) => [o.name, o.phone, o.email, who(o), Math.round(o.p * 100), when(o, today), o.items.map((i) => `${i.qty}x ${i.name}`).join(" + "), Math.round(o.value)]))}><Download className="mr-1 h-3.5 w-3.5" />CSV</Button>
            {live.slice(0, show).map((o) => <Future key={o.key} o={o} seller={who(o)} cat={site} today={today} />)}{live.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 15)}>Mostrar mais ({live.length - show})</Button>}</>}
        </> : <>
          <div className="flex flex-wrap gap-2">{BACK.map((d) => <Button key={d} size="sm" className="h-8" variant={d === back ? "default" : "outline"} aria-pressed={d === back} onClick={() => { setBack(d); setShow(15); }}>{showDay(today - d)}</Button>)}</div>
          {!trip ? <Empty>{done ? "Nessa data a loja ainda não tinha histórico suficiente no sistema." : "Voltando no tempo..."}</Empty> : <>
            <Card className="space-y-1 p-3"><p className="text-sm">Em <b>{showDay(trip.at)}</b>, só com o que se sabia até ali, o sistema apontaria <b>{many(trip.list.length, "cliente", "clientes")}</b>. Nos 30 dias seguintes, <b>{trip.hits} compraram</b>.</p>{lost.length > 0 && <p><b>{many(lost.length, "cliente não comprou", "clientes não compraram")} mais até hoje.</b> O pedido de costume deles soma {brl(lost.reduce((a, c) => a + c.order.value, 0))}. Ainda dá para chamar.</p>}</Card>
            <select aria-label="Filtrar pelo que aconteceu" className="h-9 w-full rounded-md border bg-background px-2 sm:w-auto" value={only} onChange={(e) => { setOnly(e.target.value as typeof only); setShow(15); }}><option value="">Todos ({trip.list.length})</option><option value="nunca">Não compraram mais ({lost.length})</option><option value="comprou">Compraram em 30 dias ({trip.hits})</option><option value="depois">Compraram mais tarde ({trip.list.length - trip.hits - lost.length})</option></select>
            {!past.length ? <Empty>Ninguém nesta situação.</Empty> : past.slice(0, show).map((c) => <Past key={`${trip.at}-${c.order.key}`} c={c} rest={resting(c.order)} />)}{past.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 15)}>Mostrar mais ({past.length - show})</Button>}</>}
        </>}</>}
      <p className="text-muted-foreground">Entra quem tem pelo menos o dobro da chance comum de comprar em 30 dias, até 200 clientes, só com produtos que já levou. Confira preço e estoque antes de enviar. Nada é enviado sozinho, e metas não mudam.</p>
    </div>);
}
