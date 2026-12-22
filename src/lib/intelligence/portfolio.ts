import { MARKETPLACE, buyersOf, chance, dayOf, momentOf, topCustomers, type Buyer, type Model, type Purchase } from "../../../supabase/functions/_shared/recovery";

/** Situação de cada cliente da carteira. Só lê vendas já faturadas. */
export interface Client { key: string; name: string; phone: string; email: string; seller: string; product: string; orders: number; year: number; since: number; rhythm: number | null; late: boolean; p: number | null; expected: number | null }
const DAY = 86_400_000;
const sumIn = (b: Buyer, from: number, to: number) => b.days.reduce((a, d, i) => (d > from && d <= to ? a + b.values[i] : a), 0);
const countIn = (b: Buyer, from: number, to: number) => b.days.filter((d) => d > from && d <= to).length;

export function clientsOf(buyers: Iterable<Buyer>, model: Model | null, today: number): Map<string, Client> {
  const out = new Map<string, Client>();
  for (const b of buyers) {
    const x = momentOf(b, today); if (!x || MARKETPLACE.test(b.email)) continue;
    const p = model ? chance(model, x) : null;
    out.set(b.key, { key: b.key, name: b.name, phone: b.phone, email: b.email, seller: b.seller, product: b.product, orders: b.days.length, year: sumIn(b, today - 365, today), since: x.since, rhythm: x.rhythm, late: b.days.length >= 3 && (x.ratio ?? 0) >= 1.5, p, expected: p === null ? null : p * x.ticket * model!.factor });
  }
  return out;
}

export interface Fall { client: Client; before: number; now: number; missing: number }
export interface Portfolio { clients: Map<string, Client>; top: Client[]; topShare: number; falling: Fall[]; market: number | null }
const WINDOW = 180;
/** Maiores clientes e quem ainda compra, mas bem menos do que comprava, já descontado o movimento da própria carteira. */
export function portfolio(rows: Purchase[], model: Model | null, now = new Date()): Portfolio {
  const today = dayOf(now.toISOString()), buyers = buyersOf(rows), clients = clientsOf(buyers.values(), model, today), first = [...buyers.values()].reduce((a, b) => Math.min(a, b.days[0]), Infinity);
  const top = [...topCustomers(buyers.values(), today)].map((k) => clients.get(k)).filter((c): c is Client => !!c).sort((a, b) => b.year - a.year);
  const identified = [...clients.values()].reduce((a, c) => a + c.year, 0);
  const falling: Fall[] = []; let market: number | null = null;
  // Precisa de um ano inteiro de vendas: sem os 180 dias anteriores não há com o que comparar.
  if (first <= today - 2 * WINDOW + 7) {
    let cur = 0, prev = 0;
    for (const b of buyers.values()) { cur += sumIn(b, today - WINDOW, today); prev += sumIn(b, today - 2 * WINDOW, today - WINDOW); }
    if (prev > 0) market = Math.min(2, Math.max(0.5, cur / prev));
    if (market) for (const [k, c] of clients) {
      const b = buyers.get(k)!, before = sumIn(b, today - 2 * WINDOW, today - WINDOW), value = sumIn(b, today - WINDOW, today), usual = before * market;
      if (value <= 0 || c.late || countIn(b, today - 2 * WINDOW, today - WINDOW) < 2 || value >= usual * 0.6) continue;
      falling.push({ client: c, before, now: value, missing: usual - value });
    }
  }
  return { clients, top, topShare: identified ? (top.reduce((a, c) => a + c.year, 0) / identified) * 100 : 0, falling: falling.sort((a, b) => b.missing - a.missing), market };
}

/* ---------- Orçamentos: chance de fechar pela idade e pelo valor ---------- */
export interface QuoteCase { created_at: string; paid_at?: string | null; status: string; total_value: number | null }
export interface QuoteModel { rates: { n: number; hits: number }[]; big: number; bands: Map<string, { n: number; hits: number }>; base: number }
const EDGES = [0, 2, 4, 8, 15, 31], SHRINK = 20;
const ageBand = (d: number) => EDGES.filter((e) => d >= e).length - 1;
/** Aprende com orçamentos cujo prazo de 30 dias já fechou. null com menos de 30 casos: melhor não mostrar chance do que chutar. */
export function learnQuotes(cases: QuoteCase[], now = Date.now()): QuoteModel | null {
  const done = cases.filter((c) => Number(c.total_value) > 0 && Number.isFinite(Date.parse(c.created_at)));
  const sorted = done.map((c) => Number(c.total_value)).sort((a, b) => a - b), big = sorted[Math.floor(sorted.length / 2)] || 0;
  const rates = EDGES.slice(0, 5).map(() => ({ n: 0, hits: 0 })), bands = new Map<string, { n: number; hits: number }>();
  for (const c of done) {
    const made = Date.parse(c.created_at), paid = c.status === "paid" ? (Date.parse(c.paid_at || c.created_at) - made) / DAY : Infinity;
    for (let i = 0; i < 5; i++) {
      const at = EDGES[i];
      if (made + (at + 30) * DAY > now || paid < at) break;
      const hit = paid <= at + 30, k = `${i}|${Number(c.total_value) > big}`, b = bands.get(k) ?? { n: 0, hits: 0 };
      rates[i].n++; b.n++; if (hit) { rates[i].hits++; b.hits++; } bands.set(k, b);
    }
  }
  const n = rates.reduce((a, r) => a + r.n, 0);
  return rates[0].n >= 30 ? { rates, big, bands, base: rates.reduce((a, r) => a + r.hits, 0) / n } : null;
}
export function quoteChance(m: QuoteModel | null, q: QuoteCase, now = Date.now()): number | null {
  if (!m) return null;
  const i = Math.min(4, ageBand(Math.floor((now - Date.parse(q.created_at)) / DAY))), r = m.rates[Math.max(0, i)], age = (r.hits + SHRINK * m.base) / (r.n + SHRINK), b = m.bands.get(`${Math.max(0, i)}|${Number(q.total_value) > m.big}`);
  return b ? (b.hits + SHRINK * age) / (b.n + SHRINK) : age;
}

/* ---------- Meu dia em uma fila só ---------- */
export type DayKind = "conversa" | "chamada" | "tarefa" | "orcamento" | "lead";
export interface DayItem<T = unknown> { kind: DayKind; id: string; at: string; dated?: boolean; expected: number | null; data: T }
/** Quem está esperando resposta, depois o que tem data marcada, depois o que mais deve render. */
export function dayQueue<T>(items: DayItem<T>[]): DayItem<T>[] {
  const step = (i: DayItem<T>) => (i.kind === "conversa" || i.kind === "chamada" ? 0 : i.kind === "tarefa" && i.dated ? 1 : 2);
  return [...items].sort((a, b) => step(a) - step(b) || (b.expected ?? 0) - (a.expected ?? 0) || a.at.localeCompare(b.at));
}
