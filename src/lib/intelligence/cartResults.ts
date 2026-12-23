import type { Reached } from "../../../supabase/functions/_shared/recovery";
import { MIN_PEERS, verdictOf, type Verdict } from "./recoveryProof";

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Prazo da comparação com quem não recebeu contato. */
export const COMPARE_DAYS = 15;
export interface CartRow { id: string; at: number; value: number; boughtAt: number | null; boughtValue: number; owner: string | null }
export interface CartContact { cartId: string; at: number; userId: string; how: Reached }
export interface CartTally { id: string; contacted: number; bought: number; revenue: number }
export interface CartResults extends CartTally {
  /** Metade dos primeiros contatos saiu em até tantas horas. */
  hours: number | null; people: CartTally[]; how: CartTally[];
  idle: { n: number; value: number }; idleBy: { id: string; n: number; value: number }[];
  compare: { contacted: number; bought: number; expected: number; verdict: Verdict } | null;
}

/** Só conta o contato feito depois do carrinho e antes da compra. A venda é de quem falou por último. */
export function cartResults(carts: CartRow[], contacts: CartContact[], now = Date.now()): CartResults {
  const by = new Map<string, CartContact[]>(); for (const c of contacts) (by.get(c.cartId) ?? by.set(c.cartId, []).get(c.cartId)!).push(c);
  const tally = (id: string): CartTally => ({ id, contacted: 0, bought: 0, revenue: 0 }), people = new Map<string, CartTally>(), how = new Map<string, CartTally>(), all = tally(""), waits: number[] = [];
  const get = (m: Map<string, CartTally>, id: string) => m.get(id) ?? m.set(id, tally(id)).get(id)!;
  const idle = { n: 0, value: 0 }, idleBy = new Map<string, { id: string; n: number; value: number }>(), firsts: { cart: CartRow; at: number }[] = [], free: CartRow[] = [];
  for (const c of carts) {
    const l = (by.get(c.id) || []).filter((x) => x.at >= c.at && x.at - c.at <= 30 * DAY && (c.boughtAt === null || x.at < c.boughtAt)).sort((a, b) => a.at - b.at);
    if (!l.length) {
      if (!by.has(c.id)) free.push(c);
      const age = now - c.at;
      if (c.boughtAt === null && age >= HOUR && age <= 30 * DAY) { const o = c.owner || "", x = idleBy.get(o) ?? { id: o, n: 0, value: 0 }; x.n++; x.value += c.value; idleBy.set(o, x); idle.n++; idle.value += c.value; }
      continue;
    }
    const last = l[l.length - 1]; waits.push((l[0].at - c.at) / HOUR); firsts.push({ cart: c, at: l[0].at });
    for (const t of [all, get(people, last.userId), get(how, last.how)]) { t.contacted++; if (c.boughtAt !== null) { t.bought++; t.revenue += c.boughtValue; } }
  }
  // Parecido = carrinho sem contato que ainda estava aberto com o mesmo tempo parado.
  const span = COMPARE_DAYS * DAY, cmp = { contacted: 0, bought: 0, expected: 0 }; let variance = 0;
  for (const { cart, at } of firsts) {
    if (now - at < span) continue;
    const wait = at - cart.at, peers = free.filter((f) => now - f.at >= wait + span && (f.boughtAt === null || f.boughtAt > f.at + wait)); if (peers.length < MIN_PEERS) continue;
    const hits = peers.filter((f) => f.boughtAt !== null && f.boughtAt <= f.at + wait + span).length, soft = (hits + 1) / (peers.length + 2);
    cmp.contacted++; cmp.expected += hits / peers.length; variance += soft * (1 - soft) * (1 + 1 / peers.length);
    if (cart.boughtAt !== null && cart.boughtAt <= at + span) cmp.bought++;
  }
  const order = (m: Map<string, CartTally>) => [...m.values()].sort((a, b) => b.revenue - a.revenue || b.contacted - a.contacted); waits.sort((a, b) => a - b);
  return { ...all, hours: waits.length ? waits[Math.floor((waits.length - 1) / 2)] : null, people: order(people), how: order(how), idle, idleBy: [...idleBy.values()].sort((a, b) => b.value - a.value), compare: cmp.contacted ? { ...cmp, verdict: verdictOf(cmp.contacted, cmp.bought, cmp.expected, variance) } : null };
}
