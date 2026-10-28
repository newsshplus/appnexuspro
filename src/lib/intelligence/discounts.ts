export interface DiscOrder {
  seller_id: string | null; seller_name: string | null;
  subtotal: number | null; discount_value: number | null; total_value: number | null;
  status: string; items: { sku?: string; name?: string; quantity?: number; unit_price?: number; discount_percent?: number }[] | null;
}

export const discountPct = (o: DiscOrder) => {
  const base = Number(o.subtotal || 0) + Number(o.discount_value || 0); // subtotal já vem líquido do desconto
  return base > 0 ? (Number(o.discount_value || 0) / base) * 100 : 0;
};

export const BUCKETS = [
  { label: "Sem desconto", min: -1, max: 0.001 },
  { label: "até 2%", min: 0.001, max: 2 },
  { label: "2–5%", min: 2, max: 5 },
  { label: "5–10%", min: 5, max: 10 },
  { label: "acima de 10%", min: 10, max: 1000 },
];

/** Conversão (paga / total) por faixa de desconto: mostra se dar mais desconto realmente fecha mais. */
export function conversionByBucket(orders: DiscOrder[]) {
  return BUCKETS.map((b) => {
    const list = orders.filter((o) => { const p = discountPct(o); return p > b.min && p <= b.max; });
    const paid = list.filter((o) => o.status === "paid");
    return {
      label: b.label, orders: list.length, paid: paid.length,
      rate: list.length ? (paid.length / list.length) * 100 : 0,
      discountCost: paid.reduce((a, o) => a + Number(o.discount_value || 0), 0),
    };
  });
}
