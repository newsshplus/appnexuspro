import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { PackageCheck, Repeat2, Ship } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { sameOrder, type Shipment } from "@/lib/china-shipments";
import { downloadCsv } from "@/lib/csv";
import { advices, boxResults, costOf, flowsOf, iso, num, paceAt, payBack, proofOf, type BoxLine, type BoxResult, type Bought, type Lesson, type Verdict } from "@/lib/intelligence/containerResult";
import { lotSalesQuery } from "@/lib/intelligence/queries";
import { ask, COUNT_KEY, NO_COUNT } from "@/lib/intelligence/stockCount";
import { NO_COSTS } from "@/lib/intelligence/realProfit";
import { brl, brl2 } from "@/pages/intelligence/shared";

export interface WayLine extends BoxLine { quote: string }
const br = (d: string) => d.slice(0, 10).split("-").reverse().join("/"), n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }), pct = (v: number) => `${n(v * 100)}%`;
const SAY: Record<Verdict, [string, string]> = { pago: ["Já se pagou", "text-emerald-600"], caminho: ["Vai se pagar", "text-primary"], lento: ["Devolve devagar", "text-amber-600"], prejuizo: ["Não se paga com o preço atual", "text-rose-600"], novo: ["Chegou há pouco", "text-muted-foreground"], "sem-custo": ["Sem custo na planilha", "text-muted-foreground"] };
const LESSON: [Lesson, string, string][] = [["repetir", "Repetir", "No ritmo que vendeu, acaba em até 6 meses, com preço acima do custo."], ["menos", "Comprar menos", "O que sobrou dura mais de um ano, ou ainda há lote antigo na frente."], ["nao", "Não repetir assim", "Sem venda em 4 meses, ou vendido abaixo do custo."]];
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;
const when = (b: BoxResult) => b.verdict === "pago" ? `em ${plural(b.paidIn!, "dia", "dias")}, em ${br(b.paidOn!)}` : b.verdict === "caminho" ? `em mais ${plural(b.eta!, "dia", "dias")} no ritmo de hoje` : b.verdict === "lento" ? (b.eta ? `faltam cerca de ${n(b.eta / 30)} meses no ritmo de hoje` : "quase não vende há 90 dias") : b.verdict === "prejuizo" ? `vendendo tudo, volta ${pct(b.total / b.cost)} do custo` : "";

/** Quanto cada contêiner custou, quanto já devolveu e o que ele ensina para o próximo pedido. Só lê a planilha, as vendas e o estoque. */
export default function ChinaResult({ lines, way, ships, stock, price, bought, fx, fetchedAt }: { lines: BoxLine[]; way: WayLine[]; ships: Shipment[]; stock: Map<string, number>; price: Map<string, number>; bought: Bought[]; fx: number | null; fetchedAt?: string }) {
  const q = useQuery(lotSalesQuery), costs = useSavedConfig("lucro_custos", NO_COSTS), count = useSavedConfig(COUNT_KEY, NO_COUNT), [open, setOpen] = useState(""), [find, setFind] = useState(""), [more, setMore] = useState(false), [tip, setTip] = useState<Lesson>("repetir"), [tips, setTips] = useState(false);
  const off = (costs.value.tax || 0) + (costs.value.commission || 0), today = iso(num(new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString()));
  const data = useMemo(() => {
    const good = (q.data || []).filter((r) => r.good); if (!good.length) return null; const since = good.reduce((a, r) => (r.date < a ? r.date : a), good[0].date);
    const boxes = boxResults({ lines, sales: good, since, stock, bought, fx, price, off, today }), flows = flowsOf(good, off);
    const queue = new Map<string, number>(), coming = ships.filter((s) => s.stage === "mar" || s.stage === "embarcar").sort((a, b) => (a.storeDays ?? a.days ?? 999) - (b.storeDays ?? b.days ?? 999)).map((s) => {
      const l = way.filter((i) => sameOrder(s.ref, i.supplier, i.quote)), wait = Math.max(0, s.storeDays ?? s.days ?? 0);
      const pay = payBack(l.map((i) => {
        const pace = paceAt(flows, i.sku, num(today))?.perDay || 0, before = queue.get(i.sku) || 0; queue.set(i.sku, before + i.qty);
        return { sku: i.sku, qty: i.qty, unit: costOf(i, [], fx)?.unit ?? null, ahead: Math.max(0, (stock.get(i.sku) || 0) + before - pace * wait) };
      }), flows, num(today));
      return { s, count: l.length, pay, wait };
    });
    return { since, boxes, proof: proofOf(boxes, flows, since), coming, tips: advices(boxes) };
  }, [q.data, lines, way, ships, stock, bought, fx, price, off, today]);

  if (q.isLoading) return <Card><CardContent className="p-4 text-sm text-muted-foreground">Ligando as vendas aos contêineres…</CardContent></Card>;
  if (q.error) return <Card><CardContent className="p-4 text-sm text-amber-600">Não consegui ler as vendas agora. Toque em Atualizar e abra esta aba de novo.</CardContent></Card>;
  if (!data?.boxes.length) return <Card><CardContent className="p-4 text-sm text-muted-foreground">Ainda não dá para medir. Preciso de pedidos com SKU e data de chegada no galpão, e de vendas depois dessa data.</CardContent></Card>;

  const { boxes, proof, coming } = data, valued = boxes.filter((b) => b.cost > 0), spent = valued.reduce((a, b) => a + b.cost, 0), back = valued.reduce((a, b) => a + b.revenue, 0), paid = valued.filter((b) => b.paidIn !== null).sort((a, b) => a.paidIn! - b.paidIn!), usual = paid.length ? paid[Math.floor(paid.length / 2)].paidIn! : null, idle = valued.reduce((a, b) => a + b.lines.reduce((x, l) => x + l.left * (l.cost?.unit || 0), 0), 0), lost = valued.reduce((a, b) => a + b.missingValue, 0);
  const low = find.trim().toLowerCase(), list = boxes.filter((b) => !low || `${b.ref} ${b.supplier} ${b.lines.map((l) => `${l.sku} ${l.name}`).join(" ")}`.toLowerCase().includes(low)), shown = more || low ? list : list.slice(0, 8), chosen = data.tips.filter((t) => t.lesson === tip);
  const toCount = async (b: BoxResult) => {
    const l = b.lines.filter((x) => x.missing >= 1).map((x) => ({ s: x.sku, d: today, why: `${x.missing < 1.5 ? "Falta 1 unidade" : `Faltam ${n(x.missing)} unidades`} na conta do pedido ${b.ref}.` }));
    try { await count.save((c) => ask(c, l)); toast.success(`${plural(l.length, "produto entrou", "produtos entraram")} na contagem. Veja em Vendas > Inteligência de Vendas > Contagem de estoque.`); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); }
  };
  const csv = () => downloadCsv("resultado-conteineres.csv", ["Pedido", "Chegou", "Produto", "SKU", "Quantidade", "Vendido", "Sobra", "Sem venda nem estoque", "Custo unitário", "De onde veio o custo", "Vendido (R$)", "Conselho", "Motivo"], boxes.flatMap((b) => b.lines.map((l) => [b.ref, br(l.arrived), l.name, l.sku, l.qty, l.sold, Math.round(l.left), Math.round(l.missing), l.cost ? l.cost.unit.toFixed(2).replace(".", ",") : "", l.cost?.note || "sem custo", l.revenue.toFixed(2).replace(".", ","), LESSON.find((x) => x[0] === l.lesson)?.[1] || "", l.why])));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[["Voltou do investido", spent ? pct(back / spent) : "–", `${brl(back)} de ${brl(spent)}`], ["Já se pagaram", `${paid.length} de ${valued.length}`, usual === null ? "nenhum ainda" : `metade levou até ${n(usual)} dias`], ["Parado em estoque", brl(idle), "a preço de custo, só destes pedidos"], ["Sem venda nem estoque", brl(lost), lost ? "confira abaixo onde falta" : "nada faltando"]].map(([a, b, c]) => <Card key={a}><CardContent className="p-3 sm:p-4"><p className="text-xs text-muted-foreground">{a}</p><p className="mt-1 break-words text-lg font-bold sm:text-2xl">{b}</p><p className="text-xs text-muted-foreground">{c}</p></CardContent></Card>)}
      </div>

      {coming.length > 0 && <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Ship className="h-4 w-4" />Quando os próximos devem se pagar</CardTitle></CardHeader><CardContent className="space-y-2 text-xs">
        {proof.tested > 0 ? <p>{proof.pairs.length > 0 && <>Testei esta conta em {plural(proof.pairs.length, "contêiner que já se pagou", "contêineres que já se pagaram")}, só com as vendas de antes da chegada. O erro típico foi de <b>{plural(proof.miss!, "dia", "dias")}</b>. </>}{proof.late > 0 && <span className="text-amber-600">{proof.late === 1 ? "Outro já deveria ter se pago pela previsão e ainda não se pagou." : `Outros ${proof.late} já deveriam ter se pago pela previsão e ainda não se pagaram.`}</span>}{proof.tested < 5 && " Ainda são poucos casos: use como referência."}</p> : <p className="text-amber-600">Ainda não há contêiner antigo suficiente para testar esta conta. Use como referência.</p>}
        <div className="divide-y rounded-lg border">{coming.map(({ s, count, pay, wait }) => <div key={s.ref + s.invoice} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 p-3"><div className="min-w-0 break-words"><p className="text-sm font-bold">{s.ref}</p><p className="text-muted-foreground">{s.store ? `no galpão perto de ${s.store}` : s.eta ? `navio previsto para ${s.eta}` : "sem previsão de chegada"}{pay.cost > 0 && ` · custo de cerca de ${brl(pay.cost)}`}</p></div>
          <div className="min-w-0"><p className="text-sm font-bold">{pay.days !== null ? `${n(pay.days)} dias depois de chegar` : pay.cost <= 0 ? "Sem custo para calcular" : pay.unknown > 0.4 ? "Sem base para prever" : "Não se paga em 3 anos"}</p><p className="text-muted-foreground">{pay.days !== null ? `perto de ${br(iso(num(today) + wait + pay.days))}${pay.unknown > 0.02 ? ` · ${pct(pay.unknown)} do custo é de produto novo, fora da conta` : ""}` : pay.cost <= 0 ? (count ? "os produtos não têm preço em dólar" : "não achei os produtos em nenhuma aba") : pay.unknown > 0.4 ? `${pct(pay.unknown)} do custo é de produto sem venda nos últimos 180 dias` : "o preço e o ritmo de hoje não cobrem o custo"}</p></div></div>)}</div>
      </CardContent></Card>}

      <Card><CardHeader className="pb-2"><CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base"><span className="flex items-center gap-2"><PackageCheck className="h-4 w-4" />Cada contêiner se pagou?</span><Button size="sm" variant="outline" onClick={csv}>CSV</Button></CardTitle></CardHeader><CardContent className="space-y-2 text-xs">
        <Input aria-label="Buscar contêiner ou produto" className="h-9 max-w-sm" placeholder="Buscar pedido, SKU ou produto" value={find} onChange={(e) => setFind(e.target.value)} />
        {!list.length && <p className="py-4 text-center text-muted-foreground">Nenhum contêiner com essa busca.</p>}
        {shown.map((b) => { const on = open === b.order, part = b.cost > 0 ? b.revenue / b.cost : 0, [say, tone] = SAY[b.verdict]; return (
          <div key={b.order} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-start justify-between gap-2"><div className="min-w-0 break-words"><p className="text-sm font-bold">{b.ref}</p><p className="text-muted-foreground">chegou em {br(b.arrived)}, há {plural(b.age, "dia", "dias")}</p></div><Button size="sm" variant="outline" className="h-8 shrink-0" aria-expanded={on} onClick={() => setOpen(on ? "" : b.order)}>{on ? "Fechar" : "Produtos"}</Button></div>
            <p className="text-sm"><b className={tone}>{say}</b>{when(b) && `${b.verdict === "prejuizo" || b.verdict === "lento" ? ": " : " "}${when(b)}`}</p>
            {b.cost > 0 && <><div className="h-2 overflow-hidden rounded bg-muted" role="img" aria-label={`${pct(part)} do custo já voltou`}><div className={`h-2 ${b.paidIn !== null ? "bg-emerald-600" : b.verdict === "prejuizo" ? "bg-rose-600" : "bg-primary"}`} style={{ width: `${Math.min(100, part * 100)}%` }} /></div>
              <p className="text-muted-foreground">Custou {brl(b.cost)}. Voltaram {brl(b.revenue)} ({pct(part)}), com {n(b.sold)} de {plural(b.units, "unidade vendida", "unidades vendidas")}. Lucro bruto do que vendeu: <b className={b.profit < 0 ? "text-rose-600" : "text-foreground"}>{brl(b.profit)}</b>.</p></>}
            {b.thin > 0.1 && <p className="text-amber-600">{pct(b.thin)} do custo só tem o preço da fábrica, sem imposto nem frete. O custo real é maior.</p>}
            {b.noCost > 0 && <p className="text-amber-600">{plural(b.noCost, "produto sem custo ficou", "produtos sem custo ficaram")} fora da conta, com as vendas dele{b.noCost > 1 && "s"}.</p>}
            {b.missing >= Math.max(2, b.units * 0.02) && <p className="text-rose-600">{plural(Math.round(b.missing), "unidade não foi vendida nem está", "unidades não foram vendidas nem estão")} no estoque{b.missingValue > 0 && ` (${brl(b.missingValue)})`}. Pode ser quantidade diferente na chegada, avaria, SKU trocado ou venda sem lançar. <Button size="sm" variant="outline" className="mt-1 h-8 text-foreground" onClick={() => void toCount(b)}>Pôr na contagem</Button></p>}
            {on && <div className="divide-y border-t">{b.lines.map((l, k) => <div key={k} className="space-y-0.5 py-2"><p className="break-words font-semibold">{l.name.split("\n")[0].slice(0, 120)}</p><p className="text-muted-foreground">{l.sku} · vieram {n(l.qty)}, vendeu {n(l.sold)}, sobram {n(l.left)}{l.missing >= 1 && <span className="text-rose-600">, faltam {n(l.missing)}</span>}{l.ahead >= 1 && ` · havia ${n(l.ahead)} mais antigas na frente`}</p><p>{l.cost ? <>Custo: {l.cost.note}{l.sold > 0 && <> · vendeu em média a <b className={l.revenue / l.sold < l.cost.unit ? "text-rose-600" : ""}>{brl2(l.revenue / l.sold)}</b></>}</> : <span className="text-amber-600">Sem custo em dólar na planilha</span>}</p>{l.why && <p className="text-muted-foreground">{LESSON.find((x) => x[0] === l.lesson)?.[1] ?? (l.lesson === "cedo" ? "Cedo para dizer" : "Normal")}: {l.why}</p>}</div>)}</div>}
          </div>); })}
        {!low && list.length > 8 && <Button size="sm" variant="ghost" className="w-full" onClick={() => setMore(!more)}>{more ? "Ver só os últimos 8" : `Ver todos os ${list.length}`}</Button>}
      </CardContent></Card>

      <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Repeat2 className="h-4 w-4" />O que levar para o próximo pedido</CardTitle></CardHeader><CardContent className="space-y-3 text-xs">
        <div className="flex flex-wrap gap-2">{LESSON.map(([k, name]) => <Button key={k} size="sm" variant={tip === k ? "default" : "outline"} onClick={() => { setTip(k); setTips(false); }}>{name} ({data.tips.filter((t) => t.lesson === k).length})</Button>)}</div>
        <p className="text-muted-foreground">{LESSON.find((x) => x[0] === tip)![2]} Vale sempre o último lote de cada produto.</p>
        {!chosen.length ? <p className="py-3 text-center text-muted-foreground">Nenhum produto neste grupo.</p> : <div className="divide-y rounded-lg border">{chosen.slice(0, tips ? 200 : 10).map((t) => <div key={t.sku} className="flex justify-between gap-3 p-3"><div className="min-w-0 break-words"><p className="font-semibold">{t.name.split("\n")[0].slice(0, 100)}</p><p className="text-muted-foreground">{t.sku} · último lote: {t.ref}, em {br(t.arrived)}</p></div><div className="w-[42%] shrink-0 text-right sm:w-auto sm:max-w-[45%]"><p>{t.why}</p>{tip === "repetir" ? t.perMonth >= 1 && !t.why.includes("por mês") && <p className="font-semibold">cerca de {n(t.perMonth)} por mês</p> : t.lost >= 1 && <p className="font-semibold">{brl(t.lost)} parados</p>}</div></div>)}</div>}
        {chosen.length > 10 && <Button size="sm" variant="ghost" className="w-full" onClick={() => setTips(!tips)}>{tips ? "Ver só 10" : `Ver todos os ${chosen.length}`}</Button>}
      </CardContent></Card>

      <p className="text-xs text-muted-foreground">Planilha lida em {fetchedAt ? new Date(fetchedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "–"}. Vendas faturadas desde {br(data.since)}, sem frete{off > 0 ? ` e já sem ${n(off)}% de imposto e comissão` : ""}. {off > 0 ? "" : "Imposto e comissão da venda não entraram na conta: informe em Vendas > Inteligência > Lucro real. "}A venda sai sempre do lote mais antigo. Pedidos que chegaram antes dessa data não entram, porque não há como saber o que venderam.</p>
    </div>);
}
