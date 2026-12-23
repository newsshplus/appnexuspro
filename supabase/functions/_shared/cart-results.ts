import { reached, type Reached } from "./recovery.ts";
import { codesOf, type Touch } from "./touches.ts";

export type Verdict = "cedo" | "funciona" | "sem_prova" | "atrapalha";
export const MIN_PEERS = 10, MIN_CONTACTS = 30;
/** Só afirma quando a diferença dificilmente é acaso (95%). */
export function verdictOf(contacted: number, bought: number, expected: number, variance: number): Verdict {
  if (contacted < MIN_CONTACTS) return "cedo";
  const z = (bought - expected) / Math.sqrt(variance || 1); return z >= 1.96 ? "funciona" : z <= -1.96 ? "atrapalha" : "sem_prova";
}

/** Compara o contato no primeiro dia com o que veio depois. Só afirma com 30 em cada lado e diferença que dificilmente é acaso. */
export function speedVerdict([a, b, late]: SpeedRow[]): "cedo" | "rapido" | "sem_diferenca" | "depois" {
  const n = a.contacted + b.contacted, x = a.bought + b.bought; if (n < MIN_CONTACTS || late.contacted < MIN_CONTACTS) return "cedo";
  const p = (x + late.bought) / (n + late.contacted), sd = Math.sqrt(p * (1 - p) * (1 / n + 1 / late.contacted)), z = sd ? (x / n - late.bought / late.contacted) / sd : 0;
  return z >= 1.96 ? "rapido" : z <= -1.96 ? "depois" : "sem_diferenca";
}

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Prazo da comparação com quem não recebeu contato. */
export const COMPARE_DAYS = 15;
export interface CartRow { id: string; at: number; value: number; boughtAt: number | null; boughtValue: number; owner: string | null }
export interface CartContact { cartId: string; at: number; userId: string; how: Reached }
export interface CartTally { id: string; contacted: number; bought: number; revenue: number }
export interface SpeedRow { id: "4h" | "24h" | "depois"; contacted: number; bought: number }
export interface CartResults extends CartTally {
  /** Metade dos primeiros contatos saiu em até tantas horas. */
  hours: number | null; people: CartTally[]; how: CartTally[];
  idle: { n: number; value: number }; idleBy: { id: string; n: number; value: number }[];
  /** Primeiro contato há 15 dias ou mais, por quanto tempo o carrinho esperou, e quem comprou nos 15 dias seguintes. */
  speed: { rows: SpeedRow[]; verdict: "cedo" | "rapido" | "sem_diferenca" | "depois" };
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
  const speed: SpeedRow[] = (["4h", "24h", "depois"] as const).map((id) => ({ id, contacted: 0, bought: 0 }));
  for (const { cart, at } of firsts) { if (now - at < span) continue; const w = (at - cart.at) / HOUR, s = speed[w <= 4 ? 0 : w <= 24 ? 1 : 2]; s.contacted++; if (cart.boughtAt !== null && cart.boughtAt <= at + span) s.bought++; }
  const order = (m: Map<string, CartTally>) => [...m.values()].sort((a, b) => b.revenue - a.revenue || b.contacted - a.contacted); waits.sort((a, b) => a - b);
  return { ...all, hours: waits.length ? waits[Math.floor((waits.length - 1) / 2)] : null, people: order(people), how: order(how), idle, idleBy: [...idleBy.values()].sort((a, b) => b.value - a.value), speed: { rows: speed, verdict: speedVerdict(speed) }, compare: cmp.contacted ? { ...cmp, verdict: verdictOf(cmp.contacted, cmp.bought, cmp.expected, variance) } : null };
}

export interface CartRecord { id: string; customer_email: string | null; phone: string | null; total_value: number | null; updated_at: string | null; recovered_at: string | null; recovered_value: number | null; assigned_seller_id: string | null }
export interface CartLog { cart_id: string; sent_at: string; user_id: string; channel?: string }
/** WhatsApp do sistema fica ligado ao carrinho; e-mail, ligação e conversa, ao código do cliente. */
export function cartContacts(carts: CartRecord[], touches: Touch[], log: CartLog[]): { rows: CartRow[]; contacts: CartContact[]; refused: Set<string> } {
  const contacts: CartContact[] = log.map((l) => ({ cartId: l.cart_id, at: Date.parse(l.sent_at), userId: l.user_id, how: l.channel && reached(l.channel) ? l.channel : "whatsapp" })), refused = new Set<string>(), byCode = new Map<string, Touch[]>();
  for (const t of touches) for (const k of t.codes) (byCode.get(k) ?? byCode.set(k, []).get(k)!).push(t);
  for (const c of carts) for (const t of new Set(codesOf({ phone: c.phone || "", email: c.customer_email || "" }).flatMap((k) => byCode.get(k) || []))) {
    if (!t.at || t.at < Date.parse(c.updated_at || "")) continue;
    if (t.how === "sem_interesse") refused.add(c.id);
    else if (reached(t.how) && t.analysis === "carrinho") contacts.push({ cartId: c.id, at: t.at, userId: t.userId || "", how: t.how });
  }
  return { contacts, refused, rows: carts.map((c) => ({ id: c.id, at: Date.parse(c.updated_at || ""), value: Number(c.total_value) || 0, boughtAt: c.recovered_at ? Date.parse(c.recovered_at) : null, boughtValue: Number(c.recovered_value) || 0, owner: c.assigned_seller_id })) };
}
