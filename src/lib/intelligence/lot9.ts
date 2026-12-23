import { cleanPhone, withCustomerKeys } from "@/lib/customer-segments";
import { stageOf } from "../../../supabase/functions/_shared/order-status";
import { magentoPlatformOf } from "../../../supabase/functions/_shared/magento-platform";
import { MARKETPLACE, buyersOf, dayOf, type Purchase } from "../../../supabase/functions/_shared/recovery";
import { refOf } from "../../../supabase/functions/_shared/sales-contact";
import { familyOf, type ItemRow } from "./crossSell";
import { businessDays } from "./forecast";
import type { Deal } from "./lot8";
import { learnQuotes, quoteChance } from "./portfolio";
import { median } from "./responseTimes";

const DAY = 86400_000, norm = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
export const showDay = (d: number) => new Date(d * DAY).toLocaleDateString("pt-BR", { timeZone: "UTC" });

/* ---------- Deixou de levar ---------- */
export interface Contact { key: string; name: string; phone: string; email: string; seller: string }
export interface Dropped { person: Contact; family: string; product: string; times: number; last: number; since: number; usual: number; yearly: number; lastBuy: number; still: string[] }
/** O pedido do Magento não traz o vendedor: ele vem da carteira, pelo mesmo contato. */
export function knownBy(rows: Purchase[]): Map<string, Contact> { const m = new Map<string, Contact>(); for (const b of buyersOf(rows).values()) for (const k of [b.email, cleanPhone(b.phone)]) if (k && !m.has(k)) m.set(k, b); return m; }
/** Continua comprando, mas parou com um tipo de produto que levava com frequência. É provável que esteja comprando de outro. */
export function dropped(rows: (ItemRow & { data_pedido: string })[], contacts: Purchase[], own: boolean, now = new Date()): Dropped[] {
  const today = dayOf(now.toISOString()), known = knownBy(contacts);
  const list = withCustomerKeys(rows.map((r) => ({ key: "", name: String(r.cliente || "").trim(), phone: String(r.customer_phone || ""), email: String(r.customer_email || "").trim().toLowerCase(), product: String(r.descricao || "").trim(), value: Number(r.valor_faturavel) || 0, day: dayOf(r.data_pedido) })));
  const by = new Map<string, typeof list>(); for (const r of list) if (r.key && r.value > 0 && Number.isFinite(r.day) && !MARKETPLACE.test(r.email)) (by.get(r.key) ?? by.set(r.key, []).get(r.key)!).push(r);
  const out: Dropped[] = [];
  for (const [key, l] of by) {
    const lastBuy = l.reduce((a, r) => Math.max(a, r.day), 0); if (today - lastBuy > 120) continue;
    const email = l.find((r) => r.email)?.email || "", phone = l.map((r) => cleanPhone(r.phone)).find(Boolean) || "", c = known.get(email) ?? known.get(phone); if (own && !c) continue;
    const fam = new Map<string, typeof list>(); for (const r of l) { const f = familyOf(r.product); if (f) (fam.get(f) ?? fam.set(f, []).get(f)!).push(r); }
    for (const [family, x] of fam) {
      const days = [...new Set(x.map((r) => r.day))].sort((a, b) => a - b), last = days[days.length - 1], since = today - last; if (days.length < 3) continue;
      const gaps = days.slice(1).map((d, i) => d - days[i]), usual = Math.round(median(gaps)!), later = [...new Set(l.filter((r) => r.day > last).map((r) => r.day))];
      if (since < 90 || since < Math.max(...gaps) * 1.5 || since < usual * 2 || later.length < 2) continue;
      out.push({ person: { key, name: l.find((r) => r.name)?.name || "", phone, email, seller: c?.seller || "" }, family, product: x.reduce((a, r) => (r.day > a.day ? r : a)).product, times: days.length, last, since, usual, yearly: x.filter((r) => r.day > last - 365).reduce((a, r) => a + r.value, 0), lastBuy, still: [...new Set(l.filter((r) => r.day > last).map((r) => familyOf(r.product)).filter((f) => f && f !== family))].slice(0, 3) });
    }
  }
  return out.sort((a, b) => b.yearly - a.yearly);
}

/* ---------- Carteira sem dono ---------- */
export interface CrmOwner { phone_normalized: string | null; email_normalized: string | null; assigned_to: string | null }
export type Why = "sem" | "parou" | "vinculo";
export interface Loose { person: Contact; year: number; orders: number; last: number; product: string }
export interface LooseGroup { seller: string; why: Why; lastSale: number | null; year: number; clients: Loose[] }
const IDLE = 45;
/** Clientes de quem não vende mais, de quem não tem usuário ou sem vendedor. Quem já foi entregue a alguém ativo no CRM não entra. */
export function ownerless(rows: Purchase[], team: [string, string][], crm: CrmOwner[], now = new Date()): LooseGroup[] {
  const today = dayOf(now.toISOString()), lastSale = new Map<string, number>(), names = new Set(team.map(([, n]) => norm(n)));
  for (const r of rows) { const s = norm(r.seller || ""), d = dayOf(r.date); if (s && Number.isFinite(d)) lastSale.set(s, Math.max(lastSale.get(s) ?? 0, d)); }
  // Pessoa nova, com usuário e ainda sem venda, conta como ativa.
  const idle = (s: string) => lastSale.has(s) && today - lastSale.get(s)! > IDLE, active = new Set(team.filter(([, n]) => !idle(norm(n))).map(([u]) => u)), taken = new Set<string>();
  for (const c of crm) if (c.assigned_to && active.has(c.assigned_to)) { const p = cleanPhone(c.phone_normalized); if (p) taken.add(p); if (c.email_normalized) taken.add(c.email_normalized); }
  const out = new Map<string, LooseGroup>();
  for (const b of buyersOf(rows).values()) {
    if (MARKETPLACE.test(b.email) || taken.has(cleanPhone(b.phone)) || taken.has(b.email)) continue;
    const s = norm(b.seller), why: Why | null = !s ? "sem" : idle(s) ? "parou" : !names.has(s) ? "vinculo" : null, last = b.days[b.days.length - 1]; if (!why) continue;
    const year = b.days.reduce((a, d, i) => (d > today - 365 ? a + b.values[i] : a), 0); if (year <= 0) continue;
    const g = out.get(s) ?? { seller: b.seller, why, lastSale: lastSale.get(s) ?? null, year: 0, clients: [] }; g.year += year;
    g.clients.push({ person: { key: b.key, name: b.name, phone: b.phone, email: b.email, seller: b.seller }, year, orders: b.days.length, last, product: b.product }); out.set(s, g);
  }
  for (const g of out.values()) g.clients.sort((a, b) => b.year - a.year);
  return [...out.values()].sort((a, b) => b.year - a.year);
}

/* ---------- Compras picadas ---------- */
export interface Split { person: Contact; orders: number; trips: number; freight: number; saved: number; ticket: number; gap: number; last: number; product: string }
export const TOGETHER = 15;
type Shipped = Purchase & { order?: string; company?: string; freight?: number };
/** Quem faz vários pedidos próximos e paga frete em cada um. saved = o que sobraria se cada grupo de até 15 dias pagasse só o maior frete. */
export function splitOrders(rows: Shipped[], now = new Date(), days = 180): Split[] {
  const today = dayOf(now.toISOString()), who = buyersOf(rows), by = new Map<string, Map<string, { day: number; freight: number; value: number }>>();
  for (const r of rows) {
    const day = dayOf(r.date); if (!r.key || day <= today - days || day > today || !r.order || MARKETPLACE.test(r.email)) continue;
    // O frete vem repetido em cada linha da mesma nota: conta uma vez.
    const full = String(r.order), k = `${/^\d/.test(full) ? full.split("-")[0] : full}|${r.company || ""}`, m = by.get(r.key) ?? by.set(r.key, new Map()).get(r.key)!, o = m.get(k) ?? { day, freight: 0, value: 0 };
    o.freight = Math.max(o.freight, Number(r.freight) || 0); o.value += r.value; m.set(k, o);
  }
  const out: Split[] = [];
  for (const [key, m] of by) {
    const l = [...m.values()].sort((a, b) => a.day - b.day); if (l.length < 4) continue;
    let start = -Infinity, max = 0, trips = 0, saved = 0;
    for (const o of l) { if (o.day - start > TOGETHER) { start = o.day; max = o.freight; trips++; } else { saved += Math.min(max, o.freight); max = Math.max(max, o.freight); } }
    if (l.length - trips < 2 || saved <= 0) continue;
    const b = who.get(key)!; out.push({ person: { key, name: b.name, phone: b.phone, email: b.email, seller: b.seller }, orders: l.length, trips, freight: l.reduce((a, o) => a + o.freight, 0), saved, ticket: l.reduce((a, o) => a + o.value, 0) / l.length, gap: Math.round((l[l.length - 1].day - l[0].day) / (l.length - 1)), last: l[l.length - 1].day, product: b.product });
  }
  return out.sort((a, b) => b.saved - a.saved);
}

/* ---------- Despacho ---------- */
export interface SentOrder { increment_id: string; customer_name: string | null; customer_email: string | null; customer_phone: string | null; ship_phone?: string | null; order_date: string; status: string | null; total_amount: number | null; shipping_method: string | null; payment_method: string | null; source_platform: string | null }
export interface FreightRow { numero_pedido_magento: string | null; data_emissao: string; transportadora: string | null }
export interface Waiting { order: SentOrder; days: number; channel: string }
export interface Dispatch { usual: number | null; slow: number; measured: number; onTime: number | null; months: { month: string; n: number; days: number }[]; waiting: Waiting[]; value: number }
const brDay = (iso: string) => dayOf(new Date(Date.parse(iso) - 3 * 3600_000).toISOString());
/** Dias úteis depois de `from` até `to`. Feriados contam como dia comum. */
export function workDays(from: number, to: number): number { let n = 0; for (let d = from + 1; d <= to; d++) if (![0, 6].includes(new Date(d * DAY).getUTCDay())) n++; return n; }
/** Quanto a loja leva para despachar e quais pedidos pagos já passaram do prazo de costume sem conhecimento de frete. */
export function dispatch(orders: SentOrder[], freight: FreightRow[], now = new Date()): Dispatch {
  const today = brDay(now.toISOString()), sent = new Map<string, number>();
  for (const f of freight) { const k = refOf(f.numero_pedido_magento), d = dayOf(f.data_emissao); if (k && Number.isFinite(d)) sent.set(k, Math.min(sent.get(k) ?? Infinity, d)); }
  const times: { month: string; days: number }[] = [], open: Waiting[] = [];
  for (const o of orders) {
    const day = brDay(o.order_date), out = sent.get(refOf(o.increment_id)); if (!Number.isFinite(day)) continue;
    if (out !== undefined) { if (out >= day && out - day <= 60) times.push({ month: new Date(day * DAY).toISOString().slice(0, 7), days: workDays(day, out) }); continue; }
    const s = stageOf({ status: o.status || "" }); if ((s === "pago" || s === "separacao") && !/retir|pickup|loja/i.test(o.shipping_method || "")) open.push({ order: o, days: workDays(day, today), channel: magentoPlatformOf(o) || "Site" });
  }
  const sorted = times.map((t) => t.days).sort((a, b) => a - b), enough = sorted.length >= 30, slow = enough ? Math.max(1, sorted[Math.ceil(sorted.length * 0.8) - 1]) : 3, waiting = open.filter((w) => w.days > slow).sort((a, b) => b.days - a.days || Number(b.order.total_amount) - Number(a.order.total_amount));
  const m = new Map<string, number[]>(); for (const t of times) (m.get(t.month) ?? m.set(t.month, []).get(t.month)!).push(t.days);
  return { usual: enough ? median(sorted) : null, slow, measured: sorted.length, onTime: enough ? (sorted.filter((d) => d <= 2).length / sorted.length) * 100 : null, months: [...m].filter(([, l]) => l.length >= 10).map(([month, l]) => ({ month, n: l.length, days: l.reduce((a, d) => a + d, 0) / l.length })).sort((a, b) => a.month.localeCompare(b.month)), waiting, value: waiting.reduce((a, w) => a + Number(w.order.total_amount || 0), 0) };
}

/* ---------- Quantos orçamentos fazer ---------- */
export interface QuotePlan { closed: number; rate: number; ticket: number; toClose: number; open: number; openN: number; gap: number; need: number; workdays: number; perDay: number | null; pace: number; reach: number; better: number; tight: boolean }
/** Quantos orçamentos novos pedem o valor que a pessoa digitou, pela conversão e pelo valor médio dela mesma. Não lê nem altera metas. */
export function quotePlan(list: Deal[], target: number, until: string, now = new Date()): QuotePlan | null {
  const at = now.getTime(), end = Date.parse(`${until}T23:59:59-03:00`), recent = list.filter((d) => at - d.start < 180 * DAY), done = recent.filter((d) => d.closed), won = done.filter((d) => d.paid); if (done.length < 20 || won.length < 5 || !(target > 0) || !(end > at)) return null;
  const rate = won.length / done.length, ticket = won.reduce((a, d) => a + Number(d.quote.total_value || 0), 0) / won.length, toClose = Math.max(0, Math.round(median(won.map((d) => (d.paidAt! - d.start) / DAY))!)), model = learnQuotes(list.map((d) => d.quote), at);
  // A chance aprendida é para 30 dias: prazo menor leva só a parte proporcional.
  const span = Math.min(1, (end - at) / (30 * DAY)), live = recent.filter((d) => !d.closed), open = live.reduce((a, d) => a + (quoteChance(model, d.quote, at) ?? rate) * Number(d.quote.total_value || 0), 0) * span, gap = Math.max(0, target - open), need = Math.ceil(gap / (rate * ticket));
  const from = new Date(at - 3 * 3600_000).toISOString().slice(0, 10), [y, m] = from.split("-").map(Number), [y2, m2] = until.split("-").map(Number); let workdays = 0;
  for (let i = y * 12 + m - 1; i <= y2 * 12 + m2 - 1; i++) workdays += businessDays(Math.floor(i / 12), (i % 12) + 1).filter((d) => d >= from && d <= until).length;
  const pace = list.filter((d) => at - d.start < 28 * DAY).length / 20;
  return { closed: done.length, rate: rate * 100, ticket, toClose, open, openN: live.length, gap, need, workdays, perDay: workdays ? need / workdays : null, pace, reach: open + pace * workdays * rate * ticket, better: Math.ceil(gap / (Math.min(1, rate + 0.05) * ticket)), tight: (end - at) / DAY < toClose };
}
