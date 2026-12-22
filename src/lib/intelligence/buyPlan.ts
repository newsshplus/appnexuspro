/** Quanto comprar e até quando fechar o pedido, simulando o estoque dia a dia pela previsão de vendas. */
export interface PlanInput { stock: number; daily: number[]; coming: { day: number; qty: number }[] }
export interface BuyPlan { runsOutIn: number; orderIn: number; gapDays: number; lostUnits: number; qty: number }
/** lead = dias entre pedir e poder vender; cover = por quantos dias a compra precisa durar. null = não acaba no período. */
export function buyPlan(p: PlanInput, lead: number, cover: number): BuyPlan | null {
  const arrive = new Map<number, number>(); for (const c of p.coming) { const d = Math.max(0, Math.round(c.day)); arrive.set(d, (arrive.get(d) || 0) + c.qty); }
  const end = Math.min(p.daily.length, lead + cover);
  let left = Math.max(0, p.stock), out = -1, lost = 0, gap = 0, need = 0;
  for (let i = 0; i < p.daily.length; i++) {
    left += arrive.get(i) || 0;
    const short = Math.max(0, p.daily[i] - left); left = Math.max(0, left - p.daily[i]);
    if (short > 1e-9) { if (out < 0) out = i; if (i < lead) { lost += short; gap++; } else if (i < end) need += short; }
  }
  if (out < 0 || need <= 0) return null;
  return { runsOutIn: out, orderIn: Math.max(0, out - lead), gapDays: gap, lostUnits: lost, qty: Math.ceil(need) };
}
