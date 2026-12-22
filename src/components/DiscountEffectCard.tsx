import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { discountEffect, type SiteOrder } from "@/lib/intelligence/discountEffect";
import { brl, fetchAll, pct } from "@/pages/intelligence/shared";

const LABEL = { cupom: "Com cupom", automatico: "Desconto automático", sem: "Sem desconto" } as const;

/** O desconto do site trouxe venda nova ou só reduziu o valor de quem já ia comprar? */
export default function DiscountEffectCard({ days }: { days: number }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["site-discounts"], staleTime: 30 * 60_000, retry: false, queryFn: () => fetchAll<SiteOrder>((a, b) => (supabase as any).from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,order_date,status,subtotal,discount_amount,total_amount,coupon_code,payment_method,shipping_method,source_platform").order("order_date", { ascending: false }).order("id").range(a, b), 40000) });
  const v = useMemo(() => (data ? discountEffect(data, new Date(Date.now() - days * 86_400_000).toISOString()) : null), [data, days]);
  return (
    <Card className="space-y-3 p-3 text-xs sm:p-4">
      <h3 className="text-sm font-black">Pedidos do site: o desconto trouxe venda?</h3>
      {isLoading ? <p className="text-muted-foreground">Lendo os pedidos…</p> : error || !v ? <p>Não foi possível ler os pedidos do Magento agora.</p> : !v.groups.length ? <p>Nenhum pedido do site no período.</p> : <>
        {v.couponCost > 0 && <p className="text-sm">Os cupons custaram {brl(v.couponCost)}. Destes, <b className={v.anywayCost > 0 ? "text-rose-600" : ""}>{brl(v.anywayCost)}</b> foram para {v.anywayOrders} pedido(s) de clientes que já estavam na hora normal de comprar.</p>}
        <div className="overflow-x-auto"><table className="w-full"><thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">Pedidos</th><th className="p-2 text-right">Qtd.</th><th className="p-2 text-right">Valor médio</th><th className="p-2 text-right">Desconto</th><th className="p-2 text-right">1ª compra</th><th className="p-2 text-right">Voltou em 90 dias</th></tr></thead>
          <tbody>{v.groups.map((g) => <tr key={g.kind} className="border-b last:border-0"><td className="p-2 font-bold">{LABEL[g.kind]}</td><td className="p-2 text-right">{g.orders}</td><td className="p-2 text-right font-mono">{brl(g.ticket)}</td><td className="p-2 text-right font-mono">{brl(g.cost)}</td><td className="p-2 text-right">{pct(g.newPct)}</td><td className="p-2 text-right">{g.backPct == null ? "—" : pct(g.backPct)}</td></tr>)}</tbody></table></div>
        {v.coupons.length > 0 && <div className="overflow-x-auto"><table className="w-full"><thead className="border-b text-left text-muted-foreground"><tr><th className="p-2">Cupom</th><th className="p-2 text-right">Pedidos</th><th className="p-2 text-right">Vendeu</th><th className="p-2 text-right">Custou</th><th className="p-2 text-right">1ª compra</th><th className="p-2 text-right">Já iam comprar</th></tr></thead>
          <tbody>{v.coupons.slice(0, 10).map((c) => <tr key={c.code} className="border-b last:border-0"><td className="p-2 font-bold break-all">{c.code}</td><td className="p-2 text-right">{c.orders}</td><td className="p-2 text-right font-mono">{brl(c.revenue)}</td><td className="p-2 text-right font-mono">{brl(c.cost)}</td><td className="p-2 text-right">{pct(c.newPct)}</td><td className="p-2 text-right">{c.anyway}</td></tr>)}</tbody></table></div>}
        <p className="text-muted-foreground">"Já iam comprar" são clientes com pelo menos 2 compras anteriores que usaram o cupom dentro do intervalo normal deles. É um indício, não uma prova. O desconto automático inclui os 10% do Pix e do boleto quando o Magento registra assim. "Voltou" só aparece com 20 pedidos que já completaram 90 dias.</p>
      </>}
    </Card>);
}
