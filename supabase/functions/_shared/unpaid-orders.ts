import type { CartContact, CartRow } from "./cart-results.ts";
import { cleanPhone } from "./customer-keys.ts";
import { magentoPlatformOf } from "./magento-platform.ts";
import { reached } from "./recovery.ts";
import { codesOf, type Touch } from "./touches.ts";

const phoneKey = (p?: string | null) => String(p || "").replace(/\D/g, "").slice(-8);

export interface SiteOrder {
  increment_id: string; customer_name: string | null; customer_email: string | null; customer_phone?: string | null; ship_phone?: string | null;
  total_amount: number | null; status: string | null; order_date: string; payment_method: string | null; shipping_method?: string | null; source_platform?: string | null;
}
export interface Bought { email: string | null; phone: string | null; day: string; value?: number }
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

const orderPhone = (o: SiteOrder) => cleanPhone(o.customer_phone) || cleanPhone(o.ship_phone), codes = (email: unknown, phone: unknown) => codesOf({ name: "", email: mail(email), phone: String(phone || "") });
/** Quem disse que não vai comprar, depois do pedido, sai da lista. */
export const refusedOrder = (r: UnpaidRow, touches: Touch[]) => { const k = new Set(codes(r.email, r.phone)); return touches.some((t) => t.how === "sem_interesse" && (t.at || 0) >= Date.parse(r.date) && t.codes.some((c) => k.has(c))); };
/** O contato fica ligado ao pedido que estava aberto. Virou venda se este pedido foi pago ou se o cliente comprou de novo em até 30 dias. */
export function unpaidContacts(orders: SiteOrder[], bought: Bought[], touches: Touch[], open: UnpaidRow[], now = Date.now(), days = 60): { rows: CartRow[]; contacts: CartContact[] } {
  const site = orders.filter((o) => magentoPlatformOf(o) === "Site" && !IGNORE.test(o.status || "")), isOpen = (o: SiteOrder) => PENDING.test(o.status || "") || LOST.test(o.status || "");
  const index = new Map<string, SiteOrder[]>(), sales = new Map<string, Bought[]>(), push = <T,>(m: Map<string, T[]>, ks: string[], v: T) => ks.forEach((k) => (m.get(k) ?? m.set(k, []).get(k)!).push(v));
  for (const o of site) push(index, codes(o.customer_email, orderPhone(o)), o);
  for (const b of bought) push(sales, codes(b.email, b.phone), b);
  const rows = new Map<string, CartRow>(open.map((r) => [r.order, { id: r.order, at: Date.parse(r.date), value: r.value, boughtAt: null, boughtValue: 0, owner: null }])), contacts: CartContact[] = [], used = new Set<unknown>();
  for (const t of [...touches].sort((a, b) => (a.at || 0) - (b.at || 0))) {
    if (t.analysis !== "nao_pago" || !reached(t.how) || !t.at || now - t.at > days * DAY) continue;
    const at = t.at, mine = [...new Set(t.codes.flatMap((c) => index.get(c) || []))].sort((a, b) => Date.parse(b.order_date) - Date.parse(a.order_date)), o = mine.find((x) => Date.parse(x.order_date) <= at && at - Date.parse(x.order_date) <= 30 * DAY);
    if (!o) continue;
    contacts.push({ cartId: o.increment_id, at, userId: t.userId || "", how: t.how });
    const had = rows.get(o.increment_id); if (had && had.boughtAt !== null) continue;
    const row: CartRow = { id: o.increment_id, at: Date.parse(o.order_date), value: Number(o.total_amount) || 0, boughtAt: null, boughtValue: 0, owner: null };
    const sell = (key: unknown, when: number, value: number) => { row.boughtAt = when; row.boughtValue = used.has(key) ? 0 : value; used.add(key); };
    const next = mine.filter((x) => !isOpen(x) && Date.parse(x.order_date) > at && Date.parse(x.order_date) <= at + 30 * DAY).pop();
    const day = new Date(at - 3 * 3600_000).toISOString().slice(0, 10), limit = new Date(at + 30 * DAY).toISOString().slice(0, 10), sale = [...new Set(t.codes.flatMap((c) => sales.get(c) || []))].filter((b) => b.day >= day && b.day <= limit).sort((a, b) => a.day.localeCompare(b.day))[0];
    // O Magento não informa a hora do pagamento: pedido que estava aberto no contato e hoje está pago foi pago depois dele.
    if (!isOpen(o)) sell(o, now + 1, row.value); else if (next) sell(next, Date.parse(next.order_date), Number(next.total_amount) || 0); else if (sale) sell(sale, Math.max(at + 1, Date.parse(sale.day)), sale.value || 0);
    rows.set(row.id, row);
  }
  return { rows: [...rows.values()], contacts };
}
