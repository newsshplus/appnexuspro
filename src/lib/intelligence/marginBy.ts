import { withCustomerKeys } from "@/lib/customer-segments";
import { refOf } from "../../../supabase/functions/_shared/sales-contact";

export interface CostOrder { increment_id: string; customer_name: string | null; customer_email: string | null; customer_phone: string | null; subtotal: number | null; discount_amount: number | null; magento_order_items: { sku: string | null; qty_ordered: number | null; row_total: number | null; base_cost: number | null }[] | null }
export interface MarginWho { name: string; orders: number; revenue: number; withCost: number; profit: number; pct: number | null; coverage: number }
/** Margem bruta por vendedor e por cliente, com a mesma conta de fn_margem_produto. Item sem custo fica fora da margem, nunca estimado. */
export function marginBy(orders: CostOrder[], seller: Map<string, string>, cost: Map<string, number>): { sellers: MarginWho[]; clients: MarginWho[]; linked: number } {
  const keyed = withCustomerKeys(orders.map((o) => ({ key: "", name: String(o.customer_name || "").trim(), phone: String(o.customer_phone || ""), email: String(o.customer_email || "").trim().toLowerCase(), o })));
  const S = new Map<string, MarginWho>(), C = new Map<string, MarginWho>(); let linked = 0;
  for (const { key, name, o } of keyed) {
    const sub = Number(o.subtotal) || 0, disc = Math.abs(Number(o.discount_amount) || 0), keep = sub > 0 && disc < sub ? 1 - disc / sub : 1; let rev = 0, known = 0, profit = 0;
    for (const i of o.magento_order_items || []) {
      const q = Number(i.qty_ordered) || 0, v = (Number(i.row_total) || 0) * keep; if (!(q > 0) || !(v > 0)) continue;
      const c = Number(i.base_cost) || cost.get(String(i.sku || "").trim()) || 0; rev += v; if (c > 0) { known += v; profit += v - c * q; }
    }
    if (!(rev > 0)) continue;
    const who = seller.get(refOf(o.increment_id)); if (who) linked++;
    for (const [m, k, n] of [[S, who || "", who || "Sem vendedor ligado"], [C, key, name || "Sem nome"]] as const) { const g = m.get(k) ?? { name: n, orders: 0, revenue: 0, withCost: 0, profit: 0, pct: null, coverage: 0 }; g.orders++; g.revenue += rev; g.withCost += known; g.profit += profit; m.set(k, g); }
  }
  const done = (m: Map<string, MarginWho>) => [...m.values()].map((g) => ({ ...g, pct: g.withCost > 0 ? (g.profit / g.withCost) * 100 : null, coverage: (g.withCost / g.revenue) * 100 })).sort((a, b) => b.revenue - a.revenue);
  return { sellers: done(S), clients: done(C), linked };
}
