import { HORIZON, MARKETPLACE, buyersOf, dayOf, leadCode, momentOf, type Contact, type Purchase } from "../../../supabase/functions/_shared/recovery";

export type Verdict = "cedo" | "funciona" | "sem_prova" | "atrapalha";
export interface Proof { contacted: number; bought: number; revenue: number; expected: number; expectedRevenue: number; unmatched: number; peers: number; verdict: Verdict }
export const MIN_PEERS = 10, MIN_CONTACTS = 30;
/** Só afirma quando a diferença dificilmente é acaso (95%). */
export function verdictOf(contacted: number, bought: number, expected: number, variance: number): Verdict {
  if (contacted < MIN_CONTACTS) return "cedo";
  const z = (bought - expected) / Math.sqrt(variance || 1); return z >= 1.96 ? "funciona" : z <= -1.96 ? "atrapalha" : "sem_prova";
}

/**
 * Compara quem recebeu contato com clientes na mesma situação de compra, no mesmo dia, que não receberam.
 * Só entram contatos de recompra: quem tinha carrinho ou orçamento aberto já estava com intenção de comprar e distorceria a conta.
 */
export function recoveryProof(contacts: Contact[], rows: Purchase[], now = new Date()): Proof {
  const today = dayOf(now.toISOString()), buyers = [...buyersOf(rows).values()].map((b) => ({ b, code: leadCode(b.key) })), byCode = new Map(buyers.map((x) => [x.code, x.b]));
  const touched = new Map<string, number[]>(); for (const c of contacts) touched.set(c.code, [...(touched.get(c.code) || []), c.day]);
  const free = buyers.filter(({ b }) => (b.phone || b.email) && !MARKETPLACE.test(b.email)), days = new Map<number, Map<string, { n: number; hits: number; value: number }>>(), people = new Set<string>();
  const spent = (b: { days: number[]; values: number[] }, day: number) => b.days.reduce((a, d, i) => a + (d >= day && d <= day + HORIZON ? b.values[i] : 0), 0);
  const peersAt = (day: number) => {
    const had = days.get(day); if (had) return had;
    const m = new Map<string, { n: number; hits: number; value: number }>(); days.set(day, m);
    for (const { b, code } of free) {
      if (touched.get(code)?.some((d) => Math.abs(d - day) <= HORIZON)) continue;
      const x = momentOf(b, day - 1); if (!x) continue;
      const t = m.get(x.cell) ?? { n: 0, hits: 0, value: 0 }, v = spent(b, day); t.n++; t.value += v; if (v > 0) t.hits++; m.set(x.cell, t); people.add(code);
    }
    return m;
  };
  const p: Proof = { contacted: 0, bought: 0, revenue: 0, expected: 0, expectedRevenue: 0, unmatched: 0, peers: 0, verdict: "cedo" }, last = new Map<string, number>(); let variance = 0;
  for (const c of [...contacts].sort((a, b) => a.day - b.day)) {
    if ((c.how !== "email" && c.how !== "ligacao") || (c.source !== "ritmo" && c.source !== "segunda")) continue;
    const prev = last.get(c.code); if (prev !== undefined && c.day - prev <= HORIZON) continue;
    last.set(c.code, c.day); if (today - c.day <= HORIZON) continue;
    const b = byCode.get(c.code), x = b && momentOf(b, c.day - 1), peer = x && peersAt(c.day).get(x.cell);
    if (!b || !peer || peer.n < MIN_PEERS) { p.unmatched++; continue; }
    const v = spent(b, c.day), r = peer.hits / peer.n; p.contacted++; if (v > 0) { p.bought++; p.revenue += v; }
    p.expected += r; p.expectedRevenue += peer.value / peer.n;
    const soft = (peer.hits + 1) / (peer.n + 2); variance += soft * (1 - soft) * (1 + 1 / peer.n);
  }
  p.peers = people.size;
  p.verdict = verdictOf(p.contacted, p.bought, p.expected, variance);
  return p;
}
