// Carrinho que virou compra: cruza com pedido pago do site ou do PDV pelo e-mail ou telefone do cliente.
import { cleanPhone } from "./customer-keys.ts";
import { magentoPlatformOf } from "./magento-platform.ts";

const DAY = 86_400_000, HOUR = 3_600_000;
export const BUY_DAYS = 30;
export interface CartRef { id: string; email?: string | null; phone?: string | null; at: string }
export interface PaidOrder { email?: string | null; phone?: string | null; at: string; value: number }
export interface BoughtCart { id: string; at: string; value: number }
const mail = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** Todos os carrinhos do cliente anteriores ao pedido saem da lista; o valor conta uma vez só, no mais recente. */
export function boughtCarts(carts: CartRef[], orders: PaidOrder[]): BoughtCart[] {
  // Telefone usado por mais de um e-mail é da loja ou do vendedor: não identifica o cliente.
  const owner = new Map<string, Set<string>>();
  for (const x of [...carts, ...orders]) { const p = cleanPhone(x.phone), e = mail(x.email); if (p && e) (owner.get(p) ?? owner.set(p, new Set()).get(p)!).add(e); }
  const index = new Map<string, CartRef[]>(), add = (k: string, c: CartRef) => { if (k) (index.get(k) ?? index.set(k, []).get(k)!).push(c); };
  const phoneKey = (v: unknown) => { const p = cleanPhone(v); return p && (owner.get(p)?.size ?? 0) <= 1 ? p : ""; };
  for (const c of carts) { add(mail(c.email), c); add(phoneKey(c.phone), c); }
  const done = new Map<string, BoughtCart>();
  for (const o of [...orders].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const at = Date.parse(o.at), found = new Set([...(index.get(mail(o.email)) || []), ...(index.get(phoneKey(o.phone)) || [])]);
    const hit = [...found].filter((c) => { const t = Date.parse(c.at); return !done.has(c.id) && t <= at + HOUR && at - t <= BUY_DAYS * DAY; }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    hit.forEach((c, i) => done.set(c.id, { id: c.id, at: o.at, value: i ? 0 : Number(o.value) || 0 }));
  }
  return [...done.values()];
}

const NOT_PAID = "(new,pending,pending_payment,payment_review,canceled,cancelled,closed,fraud,holded)";
async function pages(q: (a: number, b: number) => PromiseLike<{ data: any[] | null; error: any }>, max = 10): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < max; i++) { const { data, error } = await q(i * 1000, i * 1000 + 999); if (error) throw error; out.push(...(data || [])); if ((data || []).length < 1000) break; }
  return out;
}
/** Grava a compra nos carrinhos abertos dos últimos 60 dias. Devolve quantos foram marcados. */
export async function markBought(sb: any, now = Date.now()): Promise<number> {
  const since = new Date(now - 60 * DAY).toISOString();
  const [carts, site, pdv] = await Promise.all([
    pages((a, b) => sb.from("abandoned_carts").select("id,customer_email,phone,updated_at").eq("source_type", "quote").is("recovered_at", null).gte("updated_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("magento_orders").select("id,customer_email,customer_phone,order_date,total_amount,payment_method,shipping_method,source_platform").not("status", "in", NOT_PAID).gte("order_date", since).order("id").range(a, b)),
    // Sem a leitura do PDV, os pedidos do site ainda valem.
    pages((a, b) => sb.from("pdv_orders").select("id,customer_email,customer_phone,paid_at,created_at,total_value").eq("status", "paid").gte("created_at", since).order("id").range(a, b)).catch((e) => { console.error("Compras do PDV não lidas:", e?.message || e); return []; }),
  ]);
  const orders: PaidOrder[] = [
    ...site.filter((o) => magentoPlatformOf(o) === "Site").map((o) => ({ email: o.customer_email, phone: o.customer_phone, at: o.order_date, value: o.total_amount })),
    ...pdv.map((o) => ({ email: o.customer_email, phone: o.customer_phone, at: o.paid_at || o.created_at, value: o.total_value })),
  ];
  let n = 0;
  for (const x of boughtCarts(carts.map((c) => ({ id: c.id, email: c.customer_email, phone: c.phone, at: c.updated_at })), orders)) {
    const { error } = await sb.from("abandoned_carts").update({ recovered_at: x.at, recovered_value: x.value }).eq("id", x.id).is("recovered_at", null);
    if (error) throw error; n++;
  }
  return n;
}
