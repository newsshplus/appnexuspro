export interface LooseCart { id: string; value: number; /** Vendedor que já atende este cliente. */ known?: string }
export interface CartShare { id: string; carts: LooseCart[]; value: number; known: number }
/** Cliente que já tem vendedor vai para ele; o resto, do maior para o menor, para quem está com menos valor na mão. */
export function splitCarts(carts: LooseCart[], sellers: string[], holding: Map<string, number>): CartShare[] {
  const out = new Map(sellers.map((id) => [id, { id, carts: [] as LooseCart[], value: 0, known: 0 }])), sum = (s: CartShare) => (holding.get(s.id) || 0) + s.value;
  const put = (s: CartShare, c: LooseCart) => { s.carts.push(c); s.value += c.value; }, rest: LooseCart[] = [];
  for (const c of carts) { const s = c.known ? out.get(c.known) : undefined; if (s) { put(s, c); s.known++; } else rest.push(c); }
  for (const c of rest.sort((a, b) => b.value - a.value)) { const s = [...out.values()].sort((a, b) => sum(a) - sum(b) || a.carts.length - b.carts.length)[0]; if (s) put(s, c); }
  return [...out.values()].filter((s) => s.carts.length).sort((a, b) => b.value - a.value);
}
