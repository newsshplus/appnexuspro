/** Clientes recorrentes que sumiram além do ritmo normal deles. Só lê pedidos já faturados; não altera cálculo algum. */
export type PurchaseRow = { key: string; name: string; phone: string; email: string; date: string; value: number; order: string };
export type ChurnClient = { key: string; name: string; phone: string; email: string; orders: number; total: number; lastDate: string; avgIntervalDays: number; daysSince: number; overdueRatio: number };

const DAY = 86400000;

export function computeChurnRisk(rows: PurchaseRow[], opts: { now?: Date; minOrders?: number; factor?: number; maxDaysSince?: number } = {}): ChurnClient[] {
  const now = (opts.now ?? new Date()).getTime();
  const minOrders = opts.minOrders ?? 3, factor = opts.factor ?? 1.5, maxSince = opts.maxDaysSince ?? 540;
  const by = new Map<string, PurchaseRow[]>();
  for (const r of rows) if (r.key && r.date) (by.get(r.key) ?? by.set(r.key, []).get(r.key)!).push(r);
  const out: ChurnClient[] = [];
  for (const [key, list] of by) {
    // um pedido = um dia + número (várias linhas do mesmo pedido contam uma vez)
    const orders = new Map<string, PurchaseRow>();
    for (const r of list) { const k = r.order || r.date; const prev = orders.get(k); orders.set(k, prev ? { ...prev, value: prev.value + r.value } : { ...r }); }
    const days = [...orders.values()].map((o) => Date.parse(o.date)).filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
    if (days.length < minOrders) continue;
    const intervals: number[] = [];
    for (let i = 1; i < days.length; i++) intervals.push((days[i] - days[i - 1]) / DAY);
    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    if (avg < 3) continue; // compra quase todo dia: não há "ritmo" útil
    const since = (now - days[days.length - 1]) / DAY;
    if (since > maxSince || since < avg * factor) continue;
    const first = list[0];
    out.push({ key, name: first.name, phone: first.phone, email: first.email, orders: days.length, total: [...orders.values()].reduce((a, o) => a + o.value, 0), lastDate: new Date(days[days.length - 1]).toISOString().slice(0, 10), avgIntervalDays: Math.round(avg), daysSince: Math.round(since), overdueRatio: since / avg });
  }
  return out.sort((a, b) => b.total - a.total);
}
