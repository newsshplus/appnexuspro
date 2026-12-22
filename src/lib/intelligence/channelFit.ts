import { magentoPlatformOf } from "../../../supabase/functions/_shared/magento-platform";
import { refOf } from "../../../supabase/functions/_shared/sales-contact";
import { payGroup, type Costs, type ProfitOrder } from "./realProfit";

export const SITE_CHANNEL = "Site";
const PAY = new Set(["Pix", "Boleto", "Cartão", "Outros"]);
export interface ChannelRow { channel: string; units: number; revenue: number; price: number; profit: number; pct: number }
export interface Chance { channel: string; price: number; unitProfit: number; pct: number; samePrice: number | null }
export interface ProductFit { sku: string; name: string; cost: number; units: number; channels: ChannelRow[]; best: ChannelRow | null; losing: ChannelRow[]; chances: Chance[]; gain: number }
export interface ChannelView { products: ProductFit[]; channels: (ChannelRow & { orders: number; feeKnown: boolean })[]; noCost: number }

/** Lucro de cada produto em cada canal. Taxa fixa, embalagem e diferença de frete são divididas pelo valor de cada item do pedido. */
export function channelFit(orders: (ProfitOrder & { magento_order_items?: any })[], freight: Map<string, number>, cost: Map<string, number>, c: Costs, min = 3): ChannelView {
  const by = new Map<string, { name: string; cost: number; ch: Map<string, { units: number; revenue: number; profit: number }> }>(), total = new Map<string, { units: number; revenue: number; profit: number; orders: number; gap: number; all: number }>(), without = new Set<string>();
  for (const o of orders) {
    const sub = Number(o.subtotal) || 0, disc = Math.abs(Number(o.discount_amount) || 0), keep = sub > 0 && disc < sub ? 1 - disc / sub : 1;
    const items = ((o.magento_order_items || []) as any[]).map((i) => ({ sku: String(i.sku || "").trim(), name: String(i.name || ""), q: Number(i.qty_ordered) || 0, v: (Number(i.row_total) || 0) * keep, u: Number(i.base_cost) || cost.get(String(i.sku || "").trim()) || 0 })).filter((i) => i.sku && i.q > 0 && i.v > 0);
    const products = items.reduce((a, i) => a + i.v, 0); if (!products) continue;
    const group = payGroup(magentoPlatformOf(o), o.payment_method), channel = PAY.has(group) ? SITE_CHANNEL : group, fee = c.fees[group], freightIn = Math.max(0, Number(o.shipping_amount) || 0), gap = (freight.get(refOf(o.increment_id)) ?? freightIn) - freightIn;
    const charge = ((products + freightIn) * ((c.tax || 0) + (fee?.pct || 0))) / 100 + (products * (c.commission || 0)) / 100 + (fee?.fixed || 0) + (c.packing || 0) + gap;
    const t = total.get(channel) ?? { units: 0, revenue: 0, profit: 0, orders: 0, gap: 0, all: 0 }; t.orders++; t.gap += gap; t.all += products; total.set(channel, t);
    for (const i of items) {
      if (!(i.u > 0)) { without.add(i.sku); continue; }
      const profit = i.v - i.u * i.q - charge * (i.v / products), g = by.get(i.sku) ?? { name: "", cost: 0, ch: new Map() }; g.name ||= i.name; g.cost = g.cost || i.u;
      const x = g.ch.get(channel) ?? { units: 0, revenue: 0, profit: 0 }; x.units += i.q; x.revenue += i.v; x.profit += profit; g.ch.set(channel, x); by.set(i.sku, g); t.units += i.q; t.revenue += i.v; t.profit += profit;
    }
  }
  const row = (channel: string, x: { units: number; revenue: number; profit: number }): ChannelRow => ({ channel, units: x.units, revenue: x.revenue, price: x.units ? x.revenue / x.units : 0, profit: x.profit, pct: x.revenue ? (x.profit / x.revenue) * 100 : 0 });
  // O site cobra por forma de pagamento: a taxa só é conhecida quando todas as usadas foram informadas.
  const known = (ch: string) => (ch === SITE_CHANNEL ? ["Pix", "Boleto", "Cartão"].every((k) => c.fees[k]?.pct != null) : c.fees[ch]?.pct != null);
  const channels = [...total].map(([ch, x]) => ({ ...row(ch, x), orders: x.orders, feeKnown: known(ch) })).sort((a, b) => b.revenue - a.revenue);
  const open = channels.filter((x) => x.channel !== SITE_CHANNEL && x.orders >= 20 && x.feeKnown);
  const products = [...by].map(([sku, g]): ProductFit => {
    const list = [...g.ch].map(([ch, x]) => row(ch, x)).sort((a, b) => b.profit / b.units - a.profit / a.units), units = list.reduce((a, x) => a + x.units, 0), solid = list.filter((x) => x.units >= min), best = solid[0] ?? null;
    const chances = !best || units < 5 ? [] : open.filter((x) => !g.ch.has(x.channel)).map((x): Chance => {
      const t = total.get(x.channel)!, rate = ((c.tax || 0) + (c.commission || 0) + (c.fees[x.channel].pct || 0)) / 100 + Math.max(0, t.gap / t.all), fixed = (c.fees[x.channel].fixed || 0) + (c.packing || 0), unitProfit = best.price * (1 - rate) - g.cost - fixed;
      return { channel: x.channel, price: best.price, unitProfit, pct: (unitProfit / best.price) * 100, samePrice: rate < 1 ? (g.cost + fixed + Math.max(0, best.profit / best.units)) / (1 - rate) : null };
    }).filter((x) => x.unitProfit > 0).sort((a, b) => b.unitProfit - a.unitProfit);
    return { sku, name: g.name || sku, cost: g.cost, units, channels: list, best, losing: solid.filter((x) => x.profit < 0), chances, gain: chances[0]?.unitProfit * units || 0 };
  }).filter((p) => p.best).sort((a, b) => b.units - a.units);
  return { products, channels, noCost: without.size };
}
