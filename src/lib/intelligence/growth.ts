import { buyersOf, chance, cutsUntil, dayOf, learn, momentOf, enoughHistory, type Purchase } from "../../../supabase/functions/_shared/recovery";

/** Análises de crescimento sobre as vendas já faturadas. Não usa nem altera metas. */
export interface SaleRow extends Purchase { order?: string; channel?: string }
const add = <K,>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) || 0) + v);

export interface Period { revenue: number; customers: number; orders: number; ticket: number; perCustomer: number }
export interface Why { now: Period; before: Period; diff: number; effects: { id: "clientes" | "frequencia" | "ticket"; value: number }[]; newValue: number; newBefore: number }
export type Base = "antes" | "ano";
/** Divide a mudança do faturamento em três causas que somam exatamente a diferença: clientes, pedidos por cliente e valor do pedido. */
export function whyChanged(rows: SaleRow[], days: number, base: Base, now = new Date()): Why | null {
  const today = dayOf(now.toISOString()), shift = base === "ano" ? 364 : days, first = new Map<string, number>(); let oldest = Infinity;
  for (const r of rows) { const d = dayOf(r.date); oldest = Math.min(oldest, d); first.set(r.key, Math.min(first.get(r.key) ?? Infinity, d)); }
  if (oldest > today - shift - days + 1) return null;
  const read = (end: number): [Period, number] => {
    const who = new Set<string>(), orders = new Set<string>(); let revenue = 0, fresh = 0;
    for (const r of rows) { const d = dayOf(r.date); if (d <= end - days || d > end) continue; who.add(r.key); orders.add(r.order || `${r.key}|${d}`); revenue += r.value; if (first.get(r.key)! > end - days) fresh += r.value; }
    return [{ revenue, customers: who.size, orders: orders.size, ticket: orders.size ? revenue / orders.size : 0, perCustomer: who.size ? orders.size / who.size : 0 }, fresh];
  };
  const [a, newValue] = read(today), [b, newBefore] = read(today - shift);
  if (a.revenue <= 0 || b.revenue <= 0) return null;
  const mean = Math.abs(a.revenue - b.revenue) < 1e-6 ? a.revenue : (a.revenue - b.revenue) / Math.log(a.revenue / b.revenue), part = (x: number, y: number) => mean * Math.log(x / y);
  return { now: a, before: b, diff: a.revenue - b.revenue, newValue, newBefore, effects: [{ id: "clientes", value: part(a.customers, b.customers) }, { id: "frequencia", value: part(a.perCustomer, b.perCustomer) }, { id: "ticket", value: part(a.ticket, b.ticket) }] };
}

export interface Worth { group: string; customers: number; first: number; year: number; backPct: number }
/** Quanto um cliente deixa nos 12 meses após a 1ª compra, pelo grupo dessa compra. Só entra quem já completou os 12 meses. */
export function customerWorth(events: { key: string; date: string; value: number; group: string }[], now = new Date(), min = 15): { all: Worth | null; groups: Worth[] } {
  const today = dayOf(now.toISOString()), by = new Map<string, { d: number; v: number; g: string }[]>(); let oldest = Infinity;
  for (const e of events) { const d = dayOf(e.date); if (!e.key || !(e.value > 0) || !Number.isFinite(d)) continue; oldest = Math.min(oldest, d); (by.get(e.key) ?? by.set(e.key, []).get(e.key)!).push({ d, v: e.value, g: e.group }); }
  const people: { g: string; first: number; year: number; back: boolean }[] = [];
  for (const list of by.values()) {
    const d0 = list.reduce((a, x) => Math.min(a, x.d), Infinity);
    // Perto do início do histórico, cliente antigo pareceria novo: exige 180 dias de folga.
    if (d0 < oldest + 180 || d0 > today - 365) continue;
    const day = list.filter((x) => x.d === d0).sort((a, b) => b.v - a.v), year = list.filter((x) => x.d < d0 + 365);
    people.push({ g: day[0].g, first: day.reduce((a, x) => a + x.v, 0), year: year.reduce((a, x) => a + x.v, 0), back: year.some((x) => x.d > d0) });
  }
  const sum = (group: string, l: typeof people): Worth => ({ group, customers: l.length, first: l.reduce((a, x) => a + x.first, 0) / l.length, year: l.reduce((a, x) => a + x.year, 0) / l.length, backPct: (l.filter((x) => x.back).length / l.length) * 100 });
  const g = new Map<string, typeof people>(); people.forEach((p) => p.g && (g.get(p.g) ?? g.set(p.g, []).get(p.g)!).push(p));
  return { all: people.length >= min ? sum("Todos", people) : null, groups: [...g].filter(([, l]) => l.length >= min).map(([k, l]) => sum(k, l)).sort((a, b) => b.year - a.year) };
}

export interface Origin { channel: string; customers: number; best: number; ratePct: number; index: number; value: number }
/** De onde vieram os 10% que mais compraram em 12 meses, pelo canal da 1ª compra conhecida. index 2 = o dobro da média. */
export function bestOrigins(rows: SaleRow[], now = new Date(), min = 20): Origin[] {
  const today = dayOf(now.toISOString()), first = new Map<string, { d: number; c: string }>(), year = new Map<string, number>();
  for (const r of rows) { const d = dayOf(r.date), f = first.get(r.key); if (r.channel && (!f || d < f.d)) first.set(r.key, { d, c: r.channel }); if (today - d < 365) add(year, r.key, r.value); }
  const list = [...year].filter(([k, v]) => v > 0 && first.has(k)).sort((a, b) => b[1] - a[1]), top = new Set(list.slice(0, Math.ceil(list.length / 10)).map(([k]) => k));
  if (list.length < 50) return [];
  const m = new Map<string, Origin>();
  for (const [k, v] of list) { const c = first.get(k)!.c, o = m.get(c) ?? { channel: c, customers: 0, best: 0, ratePct: 0, index: 0, value: 0 }; o.customers++; o.value += v; if (top.has(k)) o.best++; m.set(c, o); }
  return [...m.values()].filter((o) => o.customers >= min).map((o) => ({ ...o, ratePct: (o.best / o.customers) * 100, index: (o.best / o.customers) / (top.size / list.length) })).sort((a, b) => b.ratePct - a.ratePct);
}

export interface Fair { seller: string; clients: number; expected: number; real: number; index: number; newClients: number; newValue: number }
/** Compara cada vendedor com o que a carteira dele costumava render: quem recebeu clientes melhores não leva vantagem. */
export function fairSellers(rows: SaleRow[], now = new Date(), days = 90, min = 20): Fair[] {
  const today = dayOf(now.toISOString()), at = today - days, map = buyersOf(rows), buyers = [...map.values()], first = buyers.reduce((a, b) => Math.min(a, b.days[0]), Infinity);
  const m = learn(buyers, cutsUntil(at - days, first), days);
  if (!enoughHistory(m)) return [];
  // De quem era o cliente no início do período, e não quem vendeu por último.
  const owner = new Map<string, { d: number; s: string }>(), out = new Map<string, Fair>();
  const get = (s: string) => out.get(s) ?? out.set(s, { seller: s, clients: 0, expected: 0, real: 0, index: 0, newClients: 0, newValue: 0 }).get(s)!;
  for (const r of rows) { const d = dayOf(r.date), o = owner.get(r.key); if (d <= at && r.seller && (!o || d > o.d)) owner.set(r.key, { d, s: r.seller }); }
  for (const b of buyers) {
    const x = momentOf(b, at), s = owner.get(b.key)?.s;
    if (!x || !s) continue;
    const f = get(s); f.clients++; f.expected += chance(m, x) * x.ticket * m.factor;
    b.days.forEach((d, i) => { if (d > at && d <= today) f.real += b.values[i]; });
  }
  const fresh = new Set<string>();
  for (const r of rows) { const d = dayOf(r.date); if (d <= at || d > today || !r.seller || map.get(r.key)!.days[0] <= at) continue; const f = get(r.seller); f.newValue += r.value; if (!fresh.has(r.key)) { fresh.add(r.key); f.newClients++; } }
  return [...out.values()].filter((f) => f.clients >= min && f.expected > 0).map((f) => ({ ...f, index: f.real / f.expected })).sort((a, b) => b.index - a.index);
}
