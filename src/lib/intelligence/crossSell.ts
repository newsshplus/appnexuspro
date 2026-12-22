import { withCustomerKeys } from "@/lib/customer-segments";
import { MARKETPLACE } from "../../../supabase/functions/_shared/recovery";

/** O que clientes parecidos compram e este ainda não comprou. "Parecido" = já comprou o mesmo tipo de produto. */
export interface ItemRow { sku: string | null; descricao: string | null; customer_email: string | null; customer_phone: string | null; cliente: string | null; valor_faturavel: number | null }
export interface Suggestion { family: string; from: string; pct: number; clients: number; lift: number; product: string }
export interface CrossSell { customers: number; rules: Suggestion[]; byKey: Map<string, { name: string; phone: string; email: string; total: number; families: Set<string> }> }

const SKIP = /^(de|da|do|das|dos|para|com|sem|em|e|p|a|o|kit|kits|conjunto|jogo|par|peca|pecas|unidade|un|novo|nova|\d.*)$/;
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ");
/** Tipo do produto pelo nome: "Kit 3 Cadeiras Gamer Preta" vira "cadeira". */
export function familyOf(name: string | null | undefined): string {
  const w = plain(String(name || "")).split(/\s+/).find((x) => x.length > 2 && !SKIP.test(x)) || "";
  return w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
}

export function crossSell(rows: ItemRow[], minBoth = 8): CrossSell {
  const byKey: CrossSell["byKey"] = new Map(), sold = new Map<string, Map<string, number>>();
  const list = withCustomerKeys(rows.map((r) => ({ key: "", name: String(r.cliente || "").trim(), phone: String(r.customer_phone || ""), email: String(r.customer_email || "").trim().toLowerCase(), product: String(r.descricao || "").trim(), value: Number(r.valor_faturavel) || 0 })));
  for (const r of list) {
    const f = familyOf(r.product);
    if (!f || MARKETPLACE.test(r.email)) continue;
    const c = byKey.get(r.key) ?? { name: r.name, phone: r.phone, email: r.email, total: 0, families: new Set<string>() };
    c.phone ||= r.phone; c.email ||= r.email; c.total += r.value; c.families.add(f); byKey.set(r.key, c);
    const m = sold.get(f) ?? new Map<string, number>(); m.set(r.product, (m.get(r.product) || 0) + 1); sold.set(f, m);
  }
  const has = new Map<string, number>(), both = new Map<string, number>(), n = byKey.size;
  for (const c of byKey.values()) {
    const fs = [...c.families]; fs.forEach((f) => has.set(f, (has.get(f) || 0) + 1));
    if (fs.length > 30) continue; // comprador de tudo não ensina o que combina com o quê
    for (const a of fs) for (const b of fs) if (a !== b) both.set(`${a}|${b}`, (both.get(`${a}|${b}`) || 0) + 1);
  }
  const best = new Map([...sold].map(([f, m]) => [f, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
  const rules: Suggestion[] = [];
  for (const [k, x] of both) {
    const [a, b] = k.split("|"), pct = x / has.get(a)!, lift = pct / (has.get(b)! / n);
    if (x >= minBoth && lift >= 1.2) rules.push({ from: a, family: b, clients: x, pct: pct * 100, lift, product: best.get(b)! });
  }
  return { customers: n, rules: rules.sort((a, b) => b.pct - a.pct), byKey };
}
/** Melhores tipos de produto que o cliente ainda não comprou, um por tipo. */
export function suggestFor(x: CrossSell, families: Iterable<string>, max = 3): Suggestion[] {
  const own = new Set(families), out: Suggestion[] = [];
  for (const r of x.rules) { if (own.has(r.from) && !own.has(r.family) && !out.some((o) => o.family === r.family)) out.push(r); if (out.length >= max) break; }
  return out;
}
