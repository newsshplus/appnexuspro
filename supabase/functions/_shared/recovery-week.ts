// Balanço da semana em dinheiro: o que o contato com carrinhos e pedidos sem pagamento trouxe e o que ninguém procurou.
import { cartContacts, cartResults, type CartResults } from "./cart-results.ts";
import { reached, type Purchase } from "./recovery.ts";
import type { Touch } from "./touches.ts";
import { refusedOrder, unpaidContacts, unpaidOrders } from "./unpaid-orders.ts";

const DAY = 86_400_000, brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
async function pages(q: (a: number, b: number) => PromiseLike<{ data: any[] | null; error: any }>): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < 15; i++) { const { data, error } = await q(i * 1000, i * 1000 + 999); if (error) throw error; out.push(...(data || [])); if ((data || []).length < 1000) break; }
  return out;
}
export function moneyText(carts: CartResults, orders: CartResults): string {
  const won = [[carts, "carrinhos"], [orders, "pedidos sem pagamento"]].filter(([r]) => (r as CartResults).contacted) as [CartResults, string][], idle = [[carts, "carrinho", "carrinhos"], [orders, "pedido sem pagamento", "pedidos sem pagamento"]].filter(([r]) => (r as CartResults).idle.n) as [CartResults, string, string][];
  return `${won.length ? ` Nos contatos dos últimos 30 dias: ${won.map(([r, w]) => `${w}, ${r.bought} de ${r.contacted} viraram venda (${brl(r.revenue)})`).join("; ")}.` : ""}${idle.length ? ` Parados sem nenhum contato: ${idle.map(([r, one, many]) => `${r.idle.n} ${r.idle.n === 1 ? one : many} (${brl(r.idle.value)})`).join(" e ")}.` : ""}`;
}
export async function weekMoney(sb: any, touches: Touch[], rows: Purchase[], now = Date.now()): Promise<string> {
  const since = new Date(now - 60 * DAY).toISOString(), day = since.slice(0, 10);
  const [carts, log, orders] = await Promise.all([
    pages((a, b) => sb.from("abandoned_carts").select("id,customer_email,phone,total_value,updated_at,recovered_at,recovered_value,assigned_seller_id").eq("source_type", "quote").gte("updated_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("cart_recovery_log").select("id,cart_id,sent_at,user_id,channel").gte("sent_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("magento_orders").select("id,increment_id,customer_name,customer_email,customer_phone,ship_phone,total_amount,status,order_date,payment_method,shipping_method,source_platform").gte("order_date", since).order("id").range(a, b)),
  ]);
  const recent = touches.filter((t) => !reached(t.how) || (t.at || 0) >= now - 30 * DAY), c = cartContacts(carts, touches, log);
  // Contato mais antigo que 30 dias não entra no resultado, mas o carrinho dele também não é "sem contato".
  const old = new Set(c.contacts.filter((x) => x.at < now - 30 * DAY).map((x) => x.cartId)), contacts = c.contacts.filter((x) => x.at >= now - 30 * DAY), kept = new Set(contacts.map((x) => x.cartId));
  const cartRows = c.rows.filter((r) => !c.refused.has(r.id) && (!old.has(r.id) || kept.has(r.id)));
  const bought = rows.filter((r) => r.date >= day).map((r) => ({ email: r.email, phone: r.phone, day: r.date, value: r.value })), open = unpaidOrders(orders, bought, new Date(now)).rows.filter((r) => !refusedOrder(r, touches)), u = unpaidContacts(orders, bought, recent, open, now, 30);
  return moneyText(cartResults(cartRows, contacts, now), cartResults(u.rows, u.contacts, now));
}
