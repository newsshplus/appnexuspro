import { chanceIn, type Member } from "../../../supabase/functions/_shared/sales-plan";
import { codesOf, type Unified } from "./contacts";
import { normalizeName } from "./forecast";
import type { Client } from "./portfolio";

/** Chance e valor da compra de um cliente: fica o sinal que deve render mais, sem somar motivos do mesmo cliente. */
export function oddsOf(u: Unified, clients: Map<string, Client> | null): { p: number; v: number } | null {
  const c = u.person.key ? clients?.get(u.person.key) : undefined, all: { p: number; v: number }[] = [];
  if (c?.p && c.expected) all.push({ p: c.p, v: c.expected / c.p });
  for (const m of u.motives) if (m.lead ? m.lead.p > 0 : m.expected && m.value > 0) all.push(m.lead ? { p: m.lead.p, v: (m.lead.expected || m.lead.p * m.lead.value) / m.lead.p } : { p: Math.min(0.99, m.expected! / m.value), v: m.value });
  return all.sort((a, b) => b.p * b.v - a.p * a.v)[0] ?? null;
}
/** Sem nome, e-mail ou telefone: é isto que fica gravado no plano. */
export function planMembers(list: Unified[], clients: Map<string, Client> | null, team: [string, string][], days: number): Member[] {
  const who = new Map(team.map(([id, n]) => [normalizeName(n), id]));
  return list.flatMap((u) => { const o = oddsOf(u, clients), c = codesOf(u.person), s = u.seller ? who.get(normalizeName(u.seller)) : undefined; return o && c.length ? [{ c, p: Math.round(chanceIn(o.p, days) * 10000) / 10000, v: Math.round(o.v), a: u.motives[0].analysis, ...(s ? { s } : {}) }] : []; });
}
