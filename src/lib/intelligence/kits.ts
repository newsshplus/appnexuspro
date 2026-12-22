import type { Pair } from "./basketPairs";
import type { MarginRow } from "./margin";

/** Kits com os pares que já saem juntos, preço praticado e custo real. O desconto custa também nas vendas que aconteceriam sem ele. */
export interface Kit { id: string; a: { sku: string; name: string }; b: { sku: string; name: string }; orders: number; pct: number; full: number; price: number; cost: number; profit: number; marginPct: number; extra: number | null; stock: number | null }
export function kits(pairs: Pair[], margin: MarginRow[], stock: Map<string, number | null>, discountPct: number, minMargin: number, minOrders = 5): { list: Kit[]; noCost: number; thin: number } {
  const by = new Map(margin.filter((r) => r.unidades > 0 && r.receita > 0 && r.custo > 0).map((r) => [r.sku.trim(), { price: r.receita / r.unidades, cost: r.custo / r.unidades }])), list: Kit[] = []; let noCost = 0, thin = 0;
  for (const p of pairs) {
    if (p.orders < minOrders) continue;
    const x = by.get(p.a.sku.trim()), y = by.get(p.b.sku.trim()); if (!x || !y) { noCost++; continue; }
    const full = x.price + y.price, cost = x.cost + y.cost, price = full * (1 - discountPct / 100), profit = price - cost, marginPct = (profit / price) * 100;
    if (!(profit > 0) || marginPct < minMargin) { thin++; continue; }
    const sa = stock.get(p.a.sku.trim()), sb = stock.get(p.b.sku.trim()), given = (full - price) * p.orders;
    list.push({ id: `${p.a.sku}|${p.b.sku}`, a: p.a, b: p.b, orders: p.orders, pct: p.confidence * 100, full, price, cost, profit, marginPct, extra: Math.ceil(given / profit), stock: sa == null || sb == null ? null : Math.max(0, Math.min(sa, sb)) });
  }
  return { list: list.sort((a, b) => b.orders * b.profit - a.orders * a.profit), noCost, thin };
}
