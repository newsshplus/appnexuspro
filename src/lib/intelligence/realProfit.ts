import { magentoPlatformOf } from "../../../supabase/functions/_shared/magento-platform";
import { refOf } from "../../../supabase/functions/_shared/sales-contact";
import type { CostOrder } from "./marginBy";

/** Custos informados pelo dono. Vazio (null) quer dizer "não informado", que é diferente de zero. Não altera comissão paga nem metas. */
export interface Fee { pct: number | null; fixed: number | null }
export interface Costs { tax: number | null; commission: number | null; packing: number | null; fees: Record<string, Fee> }
export const NO_COSTS: Costs = { tax: null, commission: null, packing: null, fees: {} };
export interface ProfitOrder extends CostOrder { order_date: string; shipping_amount: number | null; payment_method: string | null; shipping_method: string | null; source_platform: string | null }

/** Onde a taxa é cobrada: marketplace tem a sua; no site, depende de como o cliente pagou. */
export function payGroup(platform: string | null | undefined, payment: string | null | undefined): string {
  const market = magentoPlatformOf({ source_platform: platform, payment_method: platform }); if (market && /Mercado Livre|Amazon|Magazine|Shopee|B2W|TikTok/.test(market)) return market;
  const t = String(payment ?? "").toLowerCase();
  if (/pix/.test(t)) return "Pix"; if (/boleto|bank.?slip|billet/.test(t)) return "Boleto"; if (/cart[aã]o|credit|cc\b|_cc|card|cr[eé]dito|d[eé]bito/.test(t)) return "Cartão";
  return "Outros";
}

export interface ProfitRow { ref: string; date: string; client: string; group: string; products: number; freightIn: number; freightOut: number; realFreight: boolean; cost: number; tax: number; fee: number; commission: number; packing: number; profit: number; pct: number }
export interface GroupProfit { name: string; orders: number; revenue: number; profit: number; pct: number; losses: number }
export interface ProfitView { rows: ProfitRow[]; total: Omit<ProfitRow, "ref" | "date" | "client" | "group" | "realFreight">; noCost: number; noCostValue: number; losses: ProfitRow[]; lost: number; groups: GroupProfit[]; realFreight: number; missingFee: string[]; missing: string[] }

/** Lucro de cada pedido. Pedido com algum produto sem custo fica fora, nunca estimado. Sem o frete pago, assume que custou o que o cliente pagou. */
export function realProfit(orders: ProfitOrder[], freight: Map<string, number>, cost: Map<string, number>, c: Costs): ProfitView {
  const rows: ProfitRow[] = [], used = new Set<string>(); let noCost = 0, noCostValue = 0;
  for (const o of orders) {
    const sub = Number(o.subtotal) || 0, disc = Math.abs(Number(o.discount_amount) || 0), keep = sub > 0 && disc < sub ? 1 - disc / sub : 1; let products = 0, buy = 0, whole = true;
    for (const i of o.magento_order_items || []) {
      const q = Number(i.qty_ordered) || 0, v = (Number(i.row_total) || 0) * keep; if (!(q > 0) || !(v > 0)) continue;
      const u = Number(i.base_cost) || cost.get(String(i.sku || "").trim()) || 0; products += v; if (u > 0) buy += u * q; else whole = false;
    }
    if (!(products > 0)) continue;
    if (!whole) { noCost++; noCostValue += products; continue; }
    const group = payGroup(magentoPlatformOf(o), o.payment_method), f = c.fees[group], freightIn = Math.max(0, Number(o.shipping_amount) || 0), paid = freight.get(refOf(o.increment_id)), all = products + freightIn;
    used.add(group);
    const r = { products, freightIn, freightOut: paid ?? freightIn, cost: buy, tax: (all * (c.tax || 0)) / 100, fee: (all * (f?.pct || 0)) / 100 + (f?.fixed || 0), commission: (products * (c.commission || 0)) / 100, packing: c.packing || 0 };
    const profit = all - r.freightOut - r.cost - r.tax - r.fee - r.commission - r.packing;
    rows.push({ ref: String(o.increment_id), date: String(o.order_date).slice(0, 10), client: o.customer_name || "Sem nome", group, ...r, realFreight: paid !== undefined, profit, pct: (profit / products) * 100 });
  }
  const sum = (k: keyof ProfitView["total"]) => rows.reduce((a, r) => a + r[k], 0), products = sum("products"), profit = sum("profit"), g = new Map<string, GroupProfit>();
  for (const r of rows) { const x = g.get(r.group) ?? { name: r.group, orders: 0, revenue: 0, profit: 0, pct: 0, losses: 0 }; x.orders++; x.revenue += r.products; x.profit += r.profit; if (r.profit < 0) x.losses++; g.set(r.group, x); }
  const losses = rows.filter((r) => r.profit < 0).sort((a, b) => a.profit - b.profit);
  return {
    rows, noCost, noCostValue, losses, lost: -losses.reduce((a, r) => a + r.profit, 0), realFreight: rows.filter((r) => r.realFreight).length,
    total: { products, freightIn: sum("freightIn"), freightOut: sum("freightOut"), cost: sum("cost"), tax: sum("tax"), fee: sum("fee"), commission: sum("commission"), packing: sum("packing"), profit, pct: products > 0 ? (profit / products) * 100 : 0 },
    groups: [...g.values()].map((x) => ({ ...x, pct: (x.profit / x.revenue) * 100 })).sort((a, b) => b.revenue - a.revenue),
    missingFee: [...used].filter((k) => c.fees[k]?.pct == null), missing: [c.tax == null && "imposto", c.commission == null && "comissão", c.packing == null && "embalagem"].filter(Boolean) as string[],
  };
}
