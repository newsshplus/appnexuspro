// Compra rápida do aplicativo do cliente (sem rede, para poder ser testada).
export interface Usual { sku: string; name: string; times: number; qty: number; last: string }
/** O que a conta costuma comprar: quantos pedidos, a quantidade do último e quando foi. Pedido cancelado não conta. */
export function usualItems(orders: any[], max = 40): Usual[] {
  const m = new Map<string, Usual>();
  for (const o of [...orders].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))) {
    if (/cancel|closed|estorn/i.test(`${o.state || ""} ${o.status || ""}`)) continue;
    const here = new Map<string, { name: string; qty: number }>();
    for (const i of o.items || []) { if (i.parent_item_id || !i.sku || (i.product_type && i.product_type !== "simple" && i.product_type !== "virtual")) continue; const h = here.get(String(i.sku)); here.set(String(i.sku), { name: String(i.name || i.sku), qty: (h?.qty || 0) + (Number(i.qty_ordered) || 1) }); }
    for (const [sku, h] of here) { const u = m.get(sku); if (u) u.times++; else m.set(sku, { sku, name: h.name, times: 1, qty: h.qty, last: String(o.created_at || "").slice(0, 10) }); }
  }
  return [...m.values()].sort((a, b) => b.times - a.times || b.last.localeCompare(a.last)).slice(0, max);
}
/** "CÓDIGO quantidade" por linha, como sai de uma planilha. Sem quantidade vale 1; código repetido soma. */
export function parseList(text: string): { items: { sku: string; qty: number }[]; bad: string[] } {
  const m = new Map<string, number>(), bad: string[] = [];
  for (const line of String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const [sku, q = "1", ...rest] = line.split(/[\s;,|]+/).filter(Boolean), qty = Number(q.replace(/x$/i, ""));
    if (!sku || rest.length || !Number.isInteger(qty) || qty < 1 || qty > 999 || sku.length > 80) { bad.push(line.slice(0, 60)); continue; }
    m.set(sku, Math.min(999, (m.get(sku) || 0) + qty));
  }
  return { items: [...m].map(([sku, qty]) => ({ sku, qty })), bad };
}
export interface Tier { sku: string; price: number; price_type?: string; customer_group: string; quantity: number }
/** Preço do grupo da conta no Magento. O desconto nunca é inventado: só vale o que a loja cadastrou. */
export function groupPrice(sku: string, base: number | null, now: number | null, tiers: Tier[], group: string): { price: number | null; steps: { qty: number; price: number }[] } {
  if (!base || !now) return { price: now, steps: [] };
  const mine = tiers.filter((t) => String(t.sku).toLowerCase() === sku.toLowerCase() && (/^all groups$/i.test(t.customer_group) || (!!group && t.customer_group.toLowerCase() === group.toLowerCase())))
    .map((t) => ({ qty: Number(t.quantity) || 1, price: Math.round((t.price_type === "discount" ? base * (1 - Number(t.price) / 100) : Number(t.price)) * 100) / 100 })).filter((t) => t.price > 0);
  const price = Math.min(now, ...mine.filter((t) => t.qty <= 1).map((t) => t.price)), steps: { qty: number; price: number }[] = [];
  for (const t of mine.filter((x) => x.qty > 1).sort((a, b) => a.qty - b.qty || a.price - b.price)) if (t.price < (steps.at(-1)?.price ?? price)) steps.push(t);
  return { price, steps: steps.slice(0, 3) };
}
