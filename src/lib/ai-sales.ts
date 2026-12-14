type AiOrderLike = { status: string; total_value: number | string | null; created_at: string; paid_at: string | null };

export function summarizeAiSales(orders: AiOrderLike[]) {
  const val = (o: AiOrderLike) => Number(o.total_value || 0);
  const paid = orders.filter((o) => o.status === "paid");
  const pending = orders.filter((o) => o.status === "awaiting_payment" || o.status === "sent");
  const lost = orders.filter((o) => o.status === "canceled" || o.status === "expired");
  const times = paid
    .filter((o) => o.paid_at)
    .map((o) => (new Date(o.paid_at as string).getTime() - new Date(o.created_at).getTime()) / 3600000)
    .filter((h) => h >= 0);
  return {
    total: orders.length,
    paid: paid.length,
    pending: pending.length,
    lost: lost.length,
    paidValue: paid.reduce((s, o) => s + val(o), 0),
    pendingValue: pending.reduce((s, o) => s + val(o), 0),
    conversion: orders.length ? (paid.length / orders.length) * 100 : 0,
    avgHoursToPay: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
  };
}
