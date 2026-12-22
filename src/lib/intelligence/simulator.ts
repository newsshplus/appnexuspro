import { buyersOf, dayOf, type Purchase } from "../../../supabase/functions/_shared/recovery";

export interface SimBase { month: number; orders: number; ticket: number; margin: number | null; stopped: number; stoppedOnce: number; stoppedYear: number; oneTime: number }
/** Ponto de partida: média mensal dos últimos 12 meses e quem parou de comprar (de 120 dias a 2 anos). */
export function simBase(rows: (Purchase & { order?: string })[], margin: number | null, now = new Date()): SimBase | null {
  const today = dayOf(now.toISOString()), list = [...buyersOf(rows).values()], first = list.reduce((a, b) => Math.min(a, b.days[0]), Infinity), span = Math.min(365, today - first + 1);
  let total = 0; const orders = new Set<string>();
  for (const r of rows) { const d = dayOf(r.date); if (d > today - 365 && d <= today) { total += r.value; orders.add(r.order || `${r.key}|${d}`); } }
  if (!(total > 0) || span < 90) return null;
  const b: SimBase = { month: (total / span) * 30.4, orders: (orders.size / span) * 30.4, ticket: total / orders.size, margin, stopped: 0, stoppedOnce: 0, stoppedYear: 0, oneTime: 0 };
  for (const x of list) {
    const last = x.days[x.days.length - 1], sum = x.values.reduce((a, v) => a + v, 0);
    if (today - last >= 120 && today - last <= 730) { b.stopped++; b.stoppedOnce += sum / x.days.length; b.stoppedYear += x.days.reduce((a, d, i) => (d > last - 365 ? a + x.values[i] : a), 0); }
    if (x.days.length === 1 && today - last <= 365) b.oneTime++;
  }
  return b;
}
export interface PriceResult { revenue: number; profit: number | null; breakEven: number | null }
/** Efeito mensal de mudar o preço em x% com o volume variando y%. breakEven = queda (ou alta) de volume que deixa o lucro bruto igual. */
export function simPrice(b: SimBase, pricePct: number, volumePct: number): PriceResult {
  const x = pricePct / 100, y = volumePct / 100, revenue = b.month * ((1 + x) * (1 + y) - 1);
  if (b.margin == null) return { revenue, profit: null, breakEven: null };
  const m = b.margin / 100;
  return { revenue, profit: b.month * ((1 + y) * (m + x) - m), breakEven: m + x > 0 ? (m / (m + x) - 1) * 100 : null };
}
