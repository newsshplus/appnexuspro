/** Sugestão de recompra para um cliente (só leitura): ritmo de compra, quando "é a hora" e o que costuma levar. */
export type OrderLine = { order: string; date: string; name: string; sku: string; qty: number };
export type RepurchaseHint = {
  orders: number; avgIntervalDays: number | null; daysSince: number; lastDate: string;
  due: boolean; items: { name: string; times: number; lastDate: string }[];
};
const DAY = 86400000;

export function repurchaseHint(lines: OrderLine[], now = new Date()): RepurchaseHint | null {
  const orderDates = new Map<string, number>();
  for (const l of lines) { const t = Date.parse(l.date); if (Number.isFinite(t)) orderDates.set(l.order || l.date, Math.min(orderDates.get(l.order || l.date) ?? t, t)); }
  const days = [...orderDates.values()].sort((a, b) => a - b);
  if (!days.length) return null;
  let avg: number | null = null;
  if (days.length >= 2) { const iv: number[] = []; for (let i = 1; i < days.length; i++) iv.push((days[i] - days[i - 1]) / DAY); avg = iv.reduce((a, b) => a + b, 0) / iv.length; if (avg < 1) avg = null; }
  const daysSince = Math.max(0, (now.getTime() - days[days.length - 1]) / DAY);
  const byItem = new Map<string, { name: string; orders: Set<string>; last: number }>();
  for (const l of lines) {
    const key = (l.sku || l.name || "").trim().toLowerCase(); if (!key) continue;
    const e = byItem.get(key) ?? { name: l.name || l.sku, orders: new Set<string>(), last: 0 };
    e.orders.add(l.order || l.date); e.last = Math.max(e.last, Date.parse(l.date) || 0); byItem.set(key, e);
  }
  const items = [...byItem.values()].sort((a, b) => b.orders.size - a.orders.size || b.last - a.last).slice(0, 3)
    .map((e) => ({ name: e.name, times: e.orders.size, lastDate: new Date(e.last).toISOString().slice(0, 10) }));
  return {
    orders: days.length, avgIntervalDays: avg == null ? null : Math.round(avg), daysSince: Math.round(daysSince),
    lastDate: new Date(days[days.length - 1]).toISOString().slice(0, 10),
    due: avg != null && days.length >= 2 && daysSince >= avg * 0.8, items,
  };
}
