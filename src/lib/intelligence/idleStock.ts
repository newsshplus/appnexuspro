import { cleanPhone } from "../customer-segments";

export interface IdleInput {
  stock: { sku: string; qty: number | null; product_name: string | null }[]; sold: { sku: string; quantidade: number }[];
  prices: { product_id: string; price: number | null; sale_price: number | null; title: string | null }[]; recent: Set<string>;
  carts: { customer_name: string | null; phone: string | null; items: any; updated_at: string | null }[];
}
export interface Interested { name: string; phone: string; at: string }
export interface IdleRow { sku: string; name: string; qty: number; price: number | null; value: number; interested: Interested[] }

/** Produto com estoque e nenhuma venda no período. Quem deixou o item no carrinho vem junto: é o primeiro a chamar. */
export function idleStock({ stock, sold, prices, recent, carts }: IdleInput): IdleRow[] {
  const k = (s: unknown) => String(s ?? "").trim();
  const out = new Set(sold.filter((s) => s.quantidade > 0).map((s) => k(s.sku)));
  const price = new Map(prices.map((p) => [k(p.product_id), p]));
  const want = new Map<string, Map<string, Interested>>();
  for (const c of [...carts].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))) {
    const phone = cleanPhone(c.phone);
    if (!phone || !Array.isArray(c.items)) continue;
    for (const i of c.items) { const m = want.get(k(i?.sku)) || new Map(); if (!m.has(phone)) m.set(phone, { name: c.customer_name || phone, phone, at: c.updated_at || "" }); want.set(k(i?.sku), m); }
  }
  return stock.filter((s) => k(s.sku) && Number(s.qty) > 0 && !out.has(k(s.sku)) && !recent.has(k(s.sku))).map((s) => {
    const sku = k(s.sku), p = price.get(sku), v = Number(p?.sale_price) || Number(p?.price) || null, qty = Number(s.qty);
    return { sku, name: s.product_name || p?.title || sku, qty, price: v, value: v ? v * qty : 0, interested: [...(want.get(sku)?.values() || [])] };
  }).sort((a, b) => b.value - a.value || b.qty - a.qty);
}
