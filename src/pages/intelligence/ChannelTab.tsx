import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import CostSettings from "@/components/CostSettings";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { downloadCsv } from "@/lib/csv";
import { SITE_CHANNEL, channelFit, type ProductFit } from "@/lib/intelligence/channelFit";
import { profitQuery } from "@/lib/intelligence/queries";
import { NO_COSTS } from "@/lib/intelligence/realProfit";
import { Empty, Loading, brl, brl2, pct } from "./shared";

type View = "perde" | "levar" | "todos";
const dec = (v: number) => v.toFixed(2).replace(".", ",");

/** Onde vender cada produto: lucro por unidade em cada canal e onde ele ainda não vende. */
export default function ChannelTab() {
  const [days, setDays] = useState(180), [view, setView] = useState<View>("perde"), [show, setShow] = useState(30), cfg = useSavedConfig("lucro_custos", NO_COSTS), { data, isLoading, error } = useQuery(profitQuery(days));
  const v = useMemo(() => (data ? channelFit(data.orders, data.paid, data.cost, cfg.value) : null), [data, cfg.value]);
  const lists = useMemo((): Record<View, ProductFit[]> => { const p = v?.products || [], lost = (x: ProductFit) => x.losing.reduce((a, r) => a + r.profit, 0); return { perde: p.filter((x) => x.losing.length).sort((a, b) => lost(a) - lost(b)), levar: p.filter((x) => x.chances.length).sort((a, b) => b.gain - a.gain), todos: p }; }, [v]);
  const list = lists[view], unknown = v?.channels.filter((c) => !c.feeKnown).map((c) => c.channel) || [], markets = v?.channels.filter((c) => c.channel !== SITE_CHANNEL).map((c) => c.channel) || [];
  const pick = (x: View) => { setView(x); setShow(30); };
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Store className="h-5 w-5 text-primary" /> Produto certo em cada canal</h2><p className="text-xs text-muted-foreground">Quanto sobra de cada produto no site e em cada marketplace, já com as taxas, e quais produtos valem ser anunciados onde ainda não vendem.</p></div>
        <div className="flex flex-wrap gap-2">{[90, 180, 365].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}<Button size="sm" variant="outline" disabled={!v?.products.length} onClick={() => downloadCsv("produto-por-canal.csv", ["SKU", "Produto", "Canal", "Unidades", "Preço médio", "Lucro por unidade", "Lucro %"], v!.products.flatMap((p) => p.channels.map((c) => [p.sku, p.name, c.channel, c.units, dec(c.price), dec(c.profit / c.units), dec(c.pct)])))}>CSV</Button></div></div>
      {isLoading || cfg.loading ? <Loading /> : error || !v ? <Empty>Não foi possível ler os pedidos agora.</Empty> : <>
        {(cfg.failed || unknown.length > 0) && <Card className="border-amber-500/60 p-3 text-xs">{cfg.failed ? "Não consegui ler os custos salvos: o lucro abaixo está sem taxas." : <><b>Falta a taxa de {unknown.join(", ")}.</b> O lucro desses canais aparece maior do que é, e eles não entram em "Vale anunciar". Informe no fim da tela.</>}</Card>}
        <Card className="p-3 text-xs"><h3 className="mb-2 text-sm font-black">Resumo por canal</h3>{v.channels.map((c) => <p key={c.channel} className="flex justify-between gap-2 border-t py-1.5"><span><b>{c.channel}</b> · {c.orders} pedidos{!c.feeKnown && <span className="text-amber-600"> · sem taxa</span>}</span><b className={`shrink-0 ${c.profit < 0 ? "text-rose-600" : ""}`}>{brl(c.profit)} ({pct(c.pct, 1)})</b></p>)}<p className="pt-1 text-muted-foreground">Só produtos com custo cadastrado. {v.noCost > 0 && `${v.noCost} ficaram fora por falta de custo.`}</p></Card>
        <div className="flex flex-wrap gap-2">{([["perde", "Dão prejuízo"], ["levar", "Vale anunciar"], ["todos", "Todos"]] as [View, string][]).map(([k, l]) => <Button key={k} size="sm" variant={view === k ? "default" : "outline"} onClick={() => pick(k)}>{l} ({lists[k].length})</Button>)}</div>
        {!list.length ? <Empty>{view === "perde" ? "Nenhum produto com 3 ou mais unidades dá prejuízo em algum canal, com os custos informados." : view === "levar" ? "Nenhuma oportunidade com os dados atuais. São precisos marketplaces com 20 pedidos ou mais no período e taxa informada." : "Nenhum produto vendido tem custo cadastrado."}</Empty> : list.slice(0, show).map((p) => <Card key={p.sku} className="space-y-1 p-3 text-xs">
          <p className="break-words text-sm font-bold">{p.name}</p><p className="text-muted-foreground">{p.sku} · custo {brl2(p.cost)} · {p.units} vendidos</p>
          {p.channels.map((c) => <p key={c.channel} className="flex justify-between gap-2 border-t py-1"><span>{c.channel}{p.best === c && p.channels.length > 1 && <b className="text-emerald-600"> · melhor</b>}<span className="block text-muted-foreground">{c.units} a {brl2(c.price)}</span></span><b className={`shrink-0 ${c.profit < 0 ? "text-rose-600" : ""}`}>{brl2(c.profit / c.units)} por unidade ({pct(c.pct)})</b></p>)}
          {view !== "perde" && p.chances.slice(0, 3).map((c) => <p key={c.channel} className="border-t pt-1"><b>Anunciar em {c.channel}:</b> ao mesmo preço de {brl2(c.price)}, sobram {brl2(c.unitProfit)} por unidade ({pct(c.pct)}).{c.samePrice && c.samePrice > c.price && ` Para manter o lucro atual, o preço seria ${brl2(c.samePrice)}.`}</p>)}
        </Card>)}
        {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow((n) => n + 30)}>Mostrar mais ({list.length - show})</Button>}
        <p className="text-xs text-muted-foreground">Em "Vale anunciar", a conta mostra o lucro se vender, não garante a venda. Confira antes se o marketplace aceita o produto e o preço dos concorrentes.</p>
      </>}
      {!cfg.loading && <CostSettings costs={cfg.value} groups={["Pix", "Boleto", "Cartão", ...markets]} ready={cfg.ready} onSave={(c) => cfg.save(() => c)} />}
    </div>);
}
