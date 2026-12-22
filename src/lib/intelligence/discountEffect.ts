import { magentoPlatformOf } from "../../../supabase/functions/_shared/magento-platform";
import { withCustomerKeys } from "@/lib/customer-segments";
import { dayOf } from "../../../supabase/functions/_shared/recovery";

export interface SiteOrder { increment_id: string; customer_name: string | null; customer_email: string | null; customer_phone: string | null; order_date: string; status: string | null; subtotal: number | null; discount_amount: number | null; total_amount: number | null; coupon_code: string | null; payment_method: string | null; shipping_method: string | null; source_platform: string | null }
export type DiscountKind = "cupom" | "automatico" | "sem";
export interface DiscountGroup { kind: DiscountKind; orders: number; revenue: number; cost: number; ticket: number; newPct: number; backPct: number | null }
export interface CouponRow { code: string; orders: number; revenue: number; cost: number; newPct: number; anyway: number }
export interface DiscountEffect { groups: DiscountGroup[]; coupons: CouponRow[]; anywayCost: number; anywayOrders: number; couponCost: number }
const BAD = /^(cancell?ed|closed|fraud|holded|pending_payment|new|pending|payment_review)$/i;
/**
 * O que o desconto trouxe nos pedidos do site. "Compraria de qualquer jeito" = cliente com 2 ou mais compras antes que usou
 * cupom ainda dentro do ritmo normal dele (até 1,2 vez o intervalo médio).
 */
export function discountEffect(all: SiteOrder[], from: string, now = new Date()): DiscountEffect {
  const today = dayOf(now.toISOString()), start = dayOf(from);
  const rows = withCustomerKeys(all.filter((o) => !BAD.test(String(o.status || "")) && magentoPlatformOf(o) === "Site").map((o) => ({ key: "", name: String(o.customer_name || ""), phone: String(o.customer_phone || ""), email: String(o.customer_email || "").trim().toLowerCase(), o, d: dayOf(o.order_date) }))).sort((a, b) => a.d - b.d);
  const days = new Map<string, number[]>(); for (const r of rows) { const l = days.get(r.key) ?? days.set(r.key, []).get(r.key)!; if (l[l.length - 1] !== r.d) l.push(r.d); }
  const seen = rows.filter((r) => r.d >= start).map((r) => {
    const l = days.get(r.key)!, i = l.indexOf(r.d), cost = Math.abs(Number(r.o.discount_amount) || 0), code = String(r.o.coupon_code || "").trim().toUpperCase(), next = l[i + 1];
    return { code, cost, kind: (code ? "cupom" : cost > 0.01 ? "automatico" : "sem") as DiscountKind, revenue: Math.max(0, (Number(r.o.subtotal) || 0) - cost) || Number(r.o.total_amount) || 0, fresh: i === 0, ripe: today - r.d >= 90, back: next !== undefined && next - r.d <= 90, anyway: !!code && i >= 2 && r.d - l[i - 1] <= 1.2 * Math.max(3, (l[i - 1] - l[0]) / (i - 1)) };
  });
  const sum = (l: typeof seen, f: (x: (typeof seen)[number]) => number) => l.reduce((a, x) => a + f(x), 0), share = (l: typeof seen, f: (x: (typeof seen)[number]) => boolean) => (l.length ? (l.filter(f).length / l.length) * 100 : 0);
  const groups = (["cupom", "automatico", "sem"] as const).map((kind) => { const l = seen.filter((x) => x.kind === kind), ripe = l.filter((x) => x.ripe), revenue = sum(l, (x) => x.revenue); return { kind, orders: l.length, revenue, cost: sum(l, (x) => x.cost), ticket: l.length ? revenue / l.length : 0, newPct: share(l, (x) => x.fresh), backPct: ripe.length >= 20 ? share(ripe, (x) => x.back) : null }; }).filter((g) => g.orders);
  const codes = new Map<string, typeof seen>(); seen.forEach((x) => x.code && (codes.get(x.code) ?? codes.set(x.code, []).get(x.code)!).push(x));
  const any = seen.filter((x) => x.anyway);
  return { groups, coupons: [...codes].map(([code, l]) => ({ code, orders: l.length, revenue: sum(l, (x) => x.revenue), cost: sum(l, (x) => x.cost), newPct: share(l, (x) => x.fresh), anyway: l.filter((x) => x.anyway).length })).sort((a, b) => b.cost - a.cost), anywayCost: sum(any, (x) => x.cost), anywayOrders: any.length, couponCost: sum(seen.filter((x) => x.code), (x) => x.cost) };
}
