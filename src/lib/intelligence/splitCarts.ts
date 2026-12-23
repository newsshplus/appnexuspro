export interface LooseCart { id: string; value: number; /** Vendedor que já atende este cliente. */ known?: string }
export interface CartShare { id: string; carts: LooseCart[]; value: number; known: number }
const shuffle = <T,>(l: T[], rnd: () => number): T[] => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/** Cliente que já tem vendedor vai para ele; o resto é sorteado, um para cada por vez, para ninguém ficar com muito mais que o outro. */
export function splitCarts(carts: LooseCart[], sellers: string[], rnd: () => number = Math.random): CartShare[] {
  const out = new Map(sellers.map((id) => [id, { id, carts: [] as LooseCart[], value: 0, known: 0 }])), rest: LooseCart[] = [], turn = shuffle(sellers, rnd);
  const put = (s: CartShare, c: LooseCart) => { s.carts.push(c); s.value += c.value; };
  for (const c of carts) { const s = c.known ? out.get(c.known) : undefined; if (s) { put(s, c); s.known++; } else rest.push(c); }
  if (turn.length) shuffle(rest, rnd).forEach((c, i) => put(out.get(turn[i % turn.length])!, c));
  return [...out.values()].filter((s) => s.carts.length).sort((a, b) => b.value - a.value);
}
