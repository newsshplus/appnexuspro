import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { downloadCsv } from "@/lib/csv";
import ContainerPlan from "@/components/ContainerPlan";
import { buyPlan } from "@/lib/intelligence/buyPlan";
import { demandForecast } from "@/lib/intelligence/demand";
import { seasonQuery } from "@/lib/intelligence/queries";

export interface ChinaProduct { sku: string; name: string; supplier: string; stock: number | null; unitUsd: number | null; price: number | null; priceVista: number | null; coming: { eta: Date | null; qty: number }[]; cbm?: number | null; kg?: number | null; /** CBM estimado, não escrito na planilha. */ sized?: boolean }
const DAY = 86_400_000, br = (d: Date) => d.toLocaleDateString("pt-BR"), usd = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const saved = (k: string, d: number, max: number) => { try { const v = Number(localStorage.getItem(k)); return v > 0 && v <= max ? v : d; } catch { return d; } };

/** Quanto pedir à China e até que dia fechar, pela previsão de vendas, pelo estoque e pelo que já está a caminho. */
export default function ChinaBuyPlan({ products, bufferDays }: { products: ChinaProduct[]; bufferDays: number }) {
  const { data, isLoading } = useQuery(seasonQuery);
  const [lead, setLead] = useState(() => saved("cc_plan_lead", 120, 210)), [cover, setCover] = useState(() => saved("cc_plan_cover", 90, 120));
  const change = (k: string, max: number, set: (n: number) => void) => (e: { target: { value: string } }) => { const v = Math.max(1, Math.min(max, Number(e.target.value) || 1)); set(v); try { localStorage.setItem(k, String(v)); } catch { /* só não lembra na próxima vez */ } };
  const forecast = useMemo(() => (data ? demandForecast(data, new Date(), lead + cover + 60) : null), [data, lead, cover]);
  const rows = useMemo(() => {
    if (!forecast) return [];
    const now = Date.now(), by = new Map(forecast.products.map((p) => [p.sku.toUpperCase().replace(/\s+/g, ""), p]));
    return products.flatMap((p) => {
      const f = by.get(p.sku); if (!f || p.stock == null) return [];
      // Previsão de chegada vencida há mais de 30 dias deve já ter chegado sem baixa na planilha: não conta como mercadoria a caminho.
      const coming = p.coming.filter((c) => c.eta && c.qty > 0).map((c) => ({ day: (c.eta!.getTime() - now) / DAY + bufferDays, qty: c.qty })).filter((c) => c.day >= -30), unsure = p.coming.filter((c) => c.qty > 0 && !c.eta).length;
      const plan = buyPlan({ stock: p.stock, daily: f.daily, coming }, lead, cover), longer = plan && buyPlan({ stock: p.stock, daily: f.daily, coming }, lead, cover + 60);
      return plan && plan.orderIn <= 60 ? [{ ...p, ...plan, extra: Math.max(0, (longer?.qty || 0) - plan.qty), stock: p.stock, unsure, way: coming.reduce((a, c) => a + c.qty, 0), by: new Date(now + plan.orderIn * DAY), out: new Date(now + plan.runsOutIn * DAY) }] : [];
    }).sort((a, b) => a.orderIn - b.orderIn || b.lostUnits - a.lostUnits);
  }, [forecast, products, lead, cover, bufferDays]);
  const needs = useMemo(() => rows.map((r) => ({ sku: r.sku, name: r.name, supplier: r.supplier, qty: r.qty, extra: r.extra, orderIn: r.orderIn, unitUsd: r.unitUsd, cbm: r.cbm ?? null, kg: r.kg ?? null, sized: !!r.sized, price: r.priceVista ?? r.price })), [rows]);
  const total = rows.reduce((a, r) => a + (r.unitUsd || 0) * r.qty, 0), noPrice = rows.filter((r) => !r.unitUsd).length;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><CalendarClock className="h-4 w-4" />O que pedir e até quando</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap items-end gap-3"><label className="text-xs">Dias do pedido até poder vender<Input type="number" min={1} max={210} className="h-9 w-24" value={lead} onChange={change("cc_plan_lead", 210, setLead)} /></label><label className="text-xs">Comprar para durar (dias)<Input type="number" min={1} max={120} className="h-9 w-24" value={cover} onChange={change("cc_plan_cover", 120, setCover)} /></label>
          <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv("pedido-china.csv", ["SKU", "Produto", "Fornecedor", "Estoque", "A caminho", "Acaba em", "Pedir até", "Quantidade", "Custo unitário USD"], rows.map((r) => [r.sku, r.name, r.supplier, r.stock, r.way, br(r.out), r.orderIn ? br(r.by) : "agora", r.qty, r.unitUsd ?? ""]))}>CSV</Button></div>
        {isLoading ? <p className="text-muted-foreground">Calculando a previsão…</p> : !forecast ? <p className="text-muted-foreground">Sem vendas por produto suficientes no Magento para prever.</p> : !rows.length ? <p className="text-muted-foreground">Nada para pedir nos próximos 60 dias com estes prazos.</p> : <>
          <p><b>{rows.length}</b> produto(s) para pedir em até 60 dias{total > 0 && <>, cerca de <b>{usd(total)}</b>{noPrice > 0 && ` sem contar ${noPrice} sem preço em dólar`}</>}. <b>{rows.filter((r) => r.orderIn === 0).length}</b> já deveriam ter sido pedidos.</p>
          <div className="max-h-[520px] overflow-auto"><table className="w-full min-w-[720px] text-xs"><thead className="sticky top-0 bg-card text-left text-muted-foreground"><tr>{["Produto", "Estoque", "A caminho", "Acaba em", "Pedir até", "Quantidade", "Custo"].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.sku} className="border-t align-top"><td className="min-w-[200px] p-2"><b className="break-words">{r.name}</b><span className="block text-muted-foreground">{r.sku} · {r.supplier}</span></td><td className="p-2">{r.stock}</td><td className="p-2">{r.way || "—"}{r.unsure > 0 && <span className="block text-amber-600">{r.unsure} compra(s) sem previsão de navio</span>}</td><td className="p-2 whitespace-nowrap">{br(r.out)}</td><td className={`p-2 font-bold ${r.orderIn ? "" : "text-rose-600"}`}>{r.orderIn ? br(r.by) : "Agora"}{r.gapDays > 0 && <span className="block font-normal">{r.gapDays} dias sem produto</span>}</td><td className="p-2 text-sm font-bold">{r.qty.toLocaleString("pt-BR")}</td><td className="p-2">{r.unitUsd ? usd(r.unitUsd * r.qty) : "—"}</td></tr>)}</tbody></table></div><ContainerPlan needs={needs} /></>}
        <p className="text-xs text-muted-foreground">Usa a previsão por produto{forecast?.errorPct != null ? `, que errou em média ${Math.round(forecast.errorPct)}% por produto nos últimos meses` : ""}. Confira pedido mínimo e caixa fechada com o fornecedor.</p>
      </CardContent>
    </Card>);
}
