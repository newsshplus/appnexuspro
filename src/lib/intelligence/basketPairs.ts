/** Produtos que saem no mesmo pedido (fn_produtos_juntos). Só leitura. */
export interface PairRow { sku: string; nome: string | null; sku_par: string; nome_par: string | null; pedidos: number; pedidos_sku: number; pedidos_par: number; total_pedidos: number }
export interface Pair { a: { sku: string; name: string }; b: { sku: string; name: string }; orders: number; confidence: number; lift: number }

/** Mostra o par do lado mais útil: "quem leva A leva B em X% das vezes" com o X maior. Descarta coincidência (lift ≤ 1). */
export function buildPairs(rows: PairRow[]): Pair[] {
  return rows.map((r) => {
    const n = Number(r.pedidos), na = Number(r.pedidos_sku), nb = Number(r.pedidos_par), total = Number(r.total_pedidos);
    const x = { sku: r.sku, name: r.nome || r.sku }, y = { sku: r.sku_par, name: r.nome_par || r.sku_par };
    const flip = nb < na;
    return { a: flip ? y : x, b: flip ? x : y, orders: n, confidence: n / Math.max(1, Math.min(na, nb)), lift: na && nb ? (n * total) / (na * nb) : 0 };
  }).filter((p) => p.lift > 1).sort((p, q) => q.orders * q.confidence - p.orders * p.confidence);
}

/** O que oferecer para um carrinho: soma os pedidos de cada par e tira o que já está no carrinho. */
export function suggestForCart(rows: PairRow[], cart: string[], limit = 3): { sku: string; name: string; orders: number; pct: number }[] {
  const inCart = new Set(cart.map((s) => s.trim().toLowerCase()));
  const by = new Map<string, { sku: string; name: string; orders: number; pct: number }>();
  for (const r of rows) {
    if (inCart.has(r.sku_par.trim().toLowerCase())) continue;
    const n = Number(r.pedidos), lift = (n * Number(r.total_pedidos)) / Math.max(1, Number(r.pedidos_sku) * Number(r.pedidos_par));
    if (lift <= 1) continue;
    const cur = by.get(r.sku_par) ?? { sku: r.sku_par, name: r.nome_par || r.sku_par, orders: 0, pct: 0 };
    cur.orders += n; cur.pct = Math.max(cur.pct, (n / Math.max(1, Number(r.pedidos_sku))) * 100);
    by.set(r.sku_par, cur);
  }
  return [...by.values()].sort((a, b) => b.pct - a.pct || b.orders - a.orders).slice(0, limit);
}
