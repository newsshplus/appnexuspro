import { magentoPlatformOf } from "@/lib/auditApi";
import { cleanPhone } from "@/lib/customer-segments";
import { phoneKey } from "./messages";

export interface SiteOrder {
  increment_id: string; customer_name: string | null; customer_email: string | null; customer_phone?: string | null; ship_phone?: string | null;
  total_amount: number | null; status: string | null; order_date: string; payment_method: string | null; shipping_method?: string | null; source_platform?: string | null;
}
export interface Bought { email: string | null; phone: string | null; day: string }
export interface UnpaidRow { order: string; name: string; phone: string; email: string; value: number; date: string; canceled: boolean; method: string; tries: number }
export interface MethodRow { method: string; orders: number; unpaid: number; rate: number; value: number }

const PENDING = /^(new|pending|pending_payment|payment_review)$/i, LOST = /^cancell?ed$/i, IGNORE = /^(closed|fraud|holded)$/i;
const mail = (s: unknown) => String(s || "").trim().toLowerCase();
const DAY = 86400000;

export function paymentLabel(raw: unknown): string {
  const s = String(raw || "").toLowerCase();
  if (!s || s === "n/a") return "Não informado";
  if (/pix/.test(s)) return "Pix";
  if (/boleto|billet|slip/.test(s)) return "Boleto";
  if (/credit|cartao|creditcard|_cc|card/.test(s)) return "Cartão";
  if (/checkmo|banktransfer|deposit|transfer/.test(s)) return "Transferência ou depósito";
  return String(raw);
}

/** Pedidos do site que não viraram pagamento. Sai da lista quem comprou de novo, no site ou por nota, do dia do pedido em diante. */
export function unpaidOrders(orders: SiteOrder[], bought: Bought[], now = new Date(), listDays = 30) {
  const site = orders.filter((o) => magentoPlatformOf(o) === "Site" && !IGNORE.test(o.status || ""));
  const isOpen = (o: SiteOrder) => PENDING.test(o.status || "") || LOST.test(o.status || "");
  const phoneOf = (o: SiteOrder) => cleanPhone(o.customer_phone) || cleanPhone(o.ship_phone);
  const last = new Map<string, string>();
  const mark = (k: string, day: string) => { if (k && day > (last.get(k) || "")) last.set(k, day); };
  for (const o of site) if (!isOpen(o)) { mark(mail(o.customer_email), o.order_date.slice(0, 10)); mark(phoneKey(phoneOf(o)), o.order_date.slice(0, 10)); }
  for (const b of bought) { mark(mail(b.email), b.day); const k = phoneKey(b.phone); if (k.length === 8) mark(k, b.day); }
  const solved = (o: SiteOrder) => [mail(o.customer_email), phoneKey(phoneOf(o))].some((k) => k && (last.get(k) || "") >= o.order_date.slice(0, 10));

  const people = new Map<string, UnpaidRow>();
  for (const o of [...site].sort((a, b) => b.order_date.localeCompare(a.order_date))) {
    if (!isOpen(o) || solved(o) || now.getTime() - Date.parse(o.order_date) > listDays * DAY) continue;
    const phone = phoneOf(o), key = mail(o.customer_email) || phone || o.increment_id, had = people.get(key);
    if (had) { had.tries++; had.phone ||= phone; continue; } // tentou mais de uma vez: vale o pedido mais recente
    people.set(key, { order: o.increment_id, name: (o.customer_name || "").trim() || "Cliente", phone, email: mail(o.customer_email), value: Number(o.total_amount) || 0, date: o.order_date, canceled: LOST.test(o.status || ""), method: paymentLabel(o.payment_method), tries: 1 });
  }

  // Pedido de menos de 3 dias ainda pode ser pago: fica fora da taxa por forma de pagamento.
  const m = new Map<string, MethodRow>();
  for (const o of site) {
    if (now.getTime() - Date.parse(o.order_date) < 3 * DAY) continue;
    const method = paymentLabel(o.payment_method), r = m.get(method) || { method, orders: 0, unpaid: 0, rate: 0, value: 0 };
    r.orders++; if (isOpen(o)) { r.unpaid++; r.value += Number(o.total_amount) || 0; }
    m.set(method, r);
  }
  const methods = [...m.values()].map((r) => ({ ...r, rate: (r.unpaid / r.orders) * 100 })).sort((a, b) => b.value - a.value);
  return { rows: [...people.values()].sort((a, b) => b.value - a.value), methods };
}

export function unpaidMessage(r: UnpaidRow): string {
  const f = r.name === "Cliente" ? "" : r.name.split(/\s+/)[0];
  return `Olá${f ? `, ${f}` : ""}! Vi que o seu pedido ${r.order} no nosso site ${r.canceled ? "acabou cancelado" : "ainda está sem pagamento"}. Teve alguma dificuldade para pagar? Se quiser, eu ajudo a concluir por aqui.`;
}
