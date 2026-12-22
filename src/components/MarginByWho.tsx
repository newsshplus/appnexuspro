import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { marginBy, type CostOrder } from "@/lib/intelligence/marginBy";
import { dayAgo } from "@/lib/intelligence/queries";
import { brl, fetchAll, pct } from "@/pages/intelligence/shared";
import { refOf } from "../../supabase/functions/_shared/sales-contact";

const db = supabase as any, OUT = "(canceled,cancelled,closed,fraud,holded,pending_payment)";

/** Margem bruta por vendedor e por cliente nos pedidos do Magento. */
export default function MarginByWho({ days, low }: { days: number; low: number }) {
  const [by, setBy] = useState<"sellers" | "clients">("sellers");
  const { data, isLoading, error } = useQuery({ queryKey: ["margin-who", days], staleTime: 30 * 60_000, retry: false, queryFn: async () => {
    const from = dayAgo(days), [orders, sales, bought] = await Promise.all([
      fetchAll<CostOrder>((a, b) => db.from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,subtotal,discount_amount,magento_order_items(sku,qty_ordered,row_total,base_cost)").gte("order_date", from).not("status", "in", OUT).order("order_date", { ascending: false }).order("id").range(a, b)),
      fetchAll<any>((a, b) => db.from("sales_orders").select("id,requisicao_parceiro,vendedora").not("requisicao_parceiro", "is", null).gte("data_pedido", from).order("id").range(a, b)),
      fetchAll<any>((a, b) => db.from("purchases").select("id,sku,unit_cost_total_brl,purchase_date").gt("unit_cost_total_brl", 0).order("purchase_date", { ascending: true }).order("id").range(a, b)).catch(() => []),
    ]);
    return marginBy(orders, new Map(sales.filter((s) => s.vendedora).map((s) => [refOf(s.requisicao_parceiro), String(s.vendedora).trim()])), new Map(bought.map((b) => [String(b.sku || "").trim(), Number(b.unit_cost_total_brl)])));
  } });
  const rows = useMemo(() => data?.[by] || [], [data, by]);
  return (
    <Card className="space-y-2 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black">Margem por {by === "sellers" ? "vendedor" : "cliente"}</h3><div className="flex gap-2">{(["sellers", "clients"] as const).map((k) => <Button key={k} size="sm" variant={by === k ? "default" : "outline"} onClick={() => setBy(k)}>{k === "sellers" ? "Vendedor" : "Cliente"}</Button>)}<Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv(`margem-${by === "sellers" ? "vendedores" : "clientes"}.csv`, ["Nome", "Pedidos", "Receita", "Lucro bruto", "Margem %", "Vendas com custo %"], rows.map((r) => [r.name, r.orders, r.revenue.toFixed(2).replace(".", ","), r.profit.toFixed(2).replace(".", ","), r.pct?.toFixed(1).replace(".", ",") ?? "", r.coverage.toFixed(0)]))}>CSV</Button></div></div>
      {isLoading ? <p className="text-muted-foreground">Calculando…</p> : error || !data ? <p>Não foi possível calcular agora.</p> : !rows.length ? <p>Sem pedidos no período.</p> : <div className="overflow-x-auto"><table className="w-full"><thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">Nome</th><th className="p-2 text-right">Margem</th><th className="p-2 text-right">Lucro bruto</th><th className="p-2 text-right">Receita</th><th className="p-2 text-right">Com custo</th></tr></thead>
        <tbody>{rows.slice(0, 30).map((r, i) => <tr key={i} className="border-b last:border-0"><td className="p-2 font-bold break-words">{r.name}<span className="block font-normal text-muted-foreground">{r.orders} pedido(s)</span></td><td className={`p-2 text-right font-bold ${r.pct != null && r.pct < 0 ? "text-rose-600" : r.pct != null && r.pct < low ? "text-amber-600" : ""}`}>{r.pct == null ? "—" : pct(r.pct, 1)}</td><td className="p-2 text-right font-mono">{r.pct == null ? "—" : brl(r.profit)}</td><td className="p-2 text-right font-mono">{brl(r.revenue)}</td><td className={`p-2 text-right ${r.coverage < 70 ? "text-amber-600" : ""}`}>{pct(r.coverage)}</td></tr>)}</tbody></table></div>}
      <p className="text-muted-foreground">O vendedor vem da venda ligada ao pedido. "Com custo" mostra quanto da receita tem custo cadastrado: com pouco, a margem não representa o todo.</p>
    </Card>);
}
