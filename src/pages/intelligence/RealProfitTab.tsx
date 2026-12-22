import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Coins, Truck, Wallet } from "lucide-react";
import CostSettings from "@/components/CostSettings";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { dayAgo } from "@/lib/intelligence/queries";
import { NO_COSTS, realProfit, type ProfitOrder } from "@/lib/intelligence/realProfit";
import { refOf } from "../../../supabase/functions/_shared/sales-contact";
import { Empty, Kpi, Loading, brl, brl2, fetchAll, pct } from "./shared";

const db = supabase as any, OUT = "(canceled,cancelled,closed,fraud,holded,pending_payment)", br = (s: string) => s.split("-").reverse().join("/"), dec = (v: number) => v.toFixed(2).replace(".", ",");

/** Lucro real por pedido do Magento: produto, imposto, taxa, frete, comissão e embalagem. */
export default function RealProfitTab() {
  const [days, setDays] = useState(90), cfg = useSavedConfig("lucro_custos", NO_COSTS);
  const { data, isLoading, error } = useQuery({ queryKey: ["real-profit", days], staleTime: 30 * 60_000, retry: false, queryFn: async () => {
    const from = dayAgo(days), [orders, freight, bought] = await Promise.all([
      fetchAll<ProfitOrder>((a, b) => db.from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,order_date,status,subtotal,discount_amount,shipping_amount,payment_method,shipping_method,source_platform,magento_order_items(sku,qty_ordered,row_total,base_cost)").gte("order_date", from).not("status", "in", OUT).order("order_date", { ascending: false }).order("id").range(a, b)),
      fetchAll<any>((a, b) => db.from("freight_records").select("id,numero_pedido_magento,valor_pago_transportadora").gt("valor_pago_transportadora", 0).gte("data_emissao", from).order("id").range(a, b)).then((rows) => ({ rows, ok: true }), () => ({ rows: [] as any[], ok: false })),
      fetchAll<any>((a, b) => db.from("purchases").select("id,sku,unit_cost_total_brl,purchase_date").gt("unit_cost_total_brl", 0).order("purchase_date", { ascending: true }).order("id").range(a, b)).catch(() => []),
    ]);
    // Um pedido pode sair em mais de uma nota: os fretes somam.
    const paid = new Map<string, number>(); for (const f of freight.rows) { const k = refOf(f.numero_pedido_magento); if (k) paid.set(k, (paid.get(k) || 0) + Number(f.valor_pago_transportadora)); }
    return { orders, paid, freightOk: freight.ok, cost: new Map<string, number>(bought.map((b) => [String(b.sku || "").trim(), Number(b.unit_cost_total_brl)])) };
  } });
  const v = useMemo(() => (data ? realProfit(data.orders, data.paid, data.cost, cfg.value) : null), [data, cfg.value]);
  const t = v?.total, gaps = v ? [...v.missing, ...(v.missingFee.length ? [`taxa de ${v.missingFee.join(", ")}`] : [])] : [];
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Coins className="h-5 w-5 text-primary" /> Lucro real por pedido</h2><p className="text-xs text-muted-foreground">Pedidos do Magento depois de produto, imposto, taxas, frete, comissão e embalagem. Aluguel, salários e outras contas fixas não entram.</p></div>
        <div className="flex flex-wrap gap-2">{[30, 90, 180].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}<Button size="sm" variant="outline" disabled={!v?.rows.length} onClick={() => downloadCsv("lucro-por-pedido.csv", ["Pedido", "Data", "Cliente", "Recebe por", "Produtos", "Frete cobrado", "Frete pago", "Frete pago é real", "Custo", "Imposto", "Taxa", "Comissão", "Embalagem", "Lucro", "Lucro %"], v!.rows.map((r) => [r.ref, br(r.date), r.client, r.group, dec(r.products), dec(r.freightIn), dec(r.freightOut), r.realFreight ? "sim" : "não", dec(r.cost), dec(r.tax), dec(r.fee), dec(r.commission), dec(r.packing), dec(r.profit), dec(r.pct)]))}>CSV</Button></div></div>
      {isLoading || cfg.loading ? <Loading /> : error || !v || !t ? <Empty>Não foi possível ler os pedidos agora.</Empty> : <>
        {cfg.failed && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler os custos salvos. O lucro abaixo está sem imposto e sem taxas.</Card>}
        {!cfg.failed && gaps.length > 0 && <Card className="border-amber-500/60 p-3 text-xs"><b>O lucro real é menor que este.</b> Falta informar: {gaps.join("; ")}.</Card>}
        {!v.rows.length ? <Empty>Nenhum pedido do período tem o custo de todos os produtos. Veja a lista de produtos sem custo na aba Margem.</Empty> : <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Kpi icon={Wallet} label="Lucro no período" value={brl(t.profit)} sub={`${pct(t.pct, 1)} da venda de produtos`} tone={t.profit < 0 ? "text-rose-600" : ""} /><Kpi icon={Coins} label="Por pedido" value={brl(t.profit / v.rows.length)} sub={`${v.rows.length} pedidos na conta`} /><Kpi icon={AlertTriangle} label="Com prejuízo" value={v.losses.length} sub={`${brl(v.lost)} perdidos`} tone={v.losses.length ? "text-rose-600" : ""} /><Kpi icon={Truck} label="Frete" value={brl(t.freightIn - t.freightOut)} sub={`cobrado menos pago; real em ${pct((v.realFreight / v.rows.length) * 100)} dos pedidos`} tone={t.freightIn < t.freightOut ? "text-rose-600" : ""} /></div>
          <Card className="p-3 text-sm sm:p-4"><h3 className="mb-2 font-black">Para onde vai o dinheiro</h3>{([["Venda de produtos", t.products], ["Frete cobrado", t.freightIn], ["Custo dos produtos", -t.cost], ["Imposto", -t.tax], ["Taxas de recebimento", -t.fee], ["Frete pago", -t.freightOut], ["Comissão", -t.commission], ["Embalagem", -t.packing]] as const).map(([l, x]) => <p key={l} className="flex justify-between gap-2 py-0.5 text-xs"><span>{l}</span><span className="font-mono">{brl(x)}</span></p>)}<p className="mt-1 flex justify-between gap-2 border-t pt-2 font-bold"><span>Sobra</span><span className="font-mono">{brl(t.profit)}</span></p></Card>
          <Card className="p-3 text-xs"><h3 className="mb-2 text-sm font-black">Por forma de receber</h3>{v.groups.map((g) => <p key={g.name} className="flex justify-between gap-2 border-t py-1.5"><span><b>{g.name}</b> · {g.orders} pedidos{g.losses ? `, ${g.losses} com prejuízo` : ""}</span><b className={`shrink-0 ${g.profit < 0 ? "text-rose-600" : ""}`}>{brl(g.profit)} ({pct(g.pct, 1)})</b></p>)}</Card>
          {v.losses.length > 0 && <Card className="p-3 text-xs"><h3 className="mb-2 text-sm font-black">Pedidos que deram mais prejuízo</h3>{v.losses.slice(0, 20).map((r) => { const big = ([["custo do produto", r.cost], ["frete acima do cobrado", r.freightOut - r.freightIn], ["taxa", r.fee], ["imposto", r.tax]] as [string, number][]).sort((a, b) => b[1] - a[1])[0]; return <div key={r.ref} className="flex justify-between gap-2 border-t py-1.5"><span className="min-w-0"><b>{r.ref}</b> · {br(r.date)} · {r.group}<span className="block break-words text-muted-foreground">{r.client} · venda de {brl2(r.products)} · maior peso: {big[0]} ({brl2(big[1])})</span></span><b className="shrink-0 text-rose-600">{brl2(r.profit)}</b></div>; })}</Card>}
        </>}
        <p className="text-xs text-muted-foreground">{v.noCost > 0 && `${v.noCost} pedidos (${brl(v.noCostValue)}) ficaram fora por falta de custo em algum produto. `}{data!.freightOk ? "Sem o frete pago registrado em Transportadoras, a conta assume que ele custou o que o cliente pagou." : "Não consegui ler os fretes pagos: a conta assume que custaram o que o cliente pagou."}</p>
      </>}
      {!cfg.loading && <CostSettings costs={cfg.value} groups={v?.groups.length ? v.groups.map((g) => g.name) : ["Pix", "Boleto", "Cartão"]} ready={cfg.ready} onSave={(c) => cfg.save(() => c)} />}
    </div>);
}
