import { cleanPhone, withCustomerKeys } from "@/lib/customer-segments";
import { MARKETPLACE, buyersOf, dayOf, type Purchase } from "../../../supabase/functions/_shared/recovery";
import type { CancelSale } from "./cancellations";
import { familyOf, type ItemRow } from "./crossSell";
import { MARKET } from "./lookalike";
import { knownBy, type Contact } from "./lot9";
import { phoneKey } from "./messages";
import { median, type Msg } from "./responseTimes";

const DAY = 86400_000, norm = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const avg = (l: number[]) => l.reduce((a, x) => a + x, 0) / l.length;

/* ---------- Demora e venda ---------- */
export interface SpeedConv { id: string; contact_phone: string | null }
export interface SpeedOrder { whatsapp_conversation_id: string | null; customer_phone: string | null; created_at: string; status: string; total_value: number | null }
export interface SpeedBand { label: string; n: number; paid: number; rate: number | null }
export interface Speed { bands: SpeedBand[]; none: SpeedBand; total: number; fast: number | null; slow: number | null; sure: boolean }
const STEPS: [number, string][] = [[5, "até 5 min"], [15, "5 a 15 min"], [60, "15 min a 1 h"], [240, "1 a 4 h"], [Infinity, "mais de 4 h"]];
/** Espera até uma PESSOA responder e quantos pagaram em até 15 dias. O robô responde sempre na hora e esconderia a demora. */
export function speedEffect(msgs: Msg[], convs: SpeedConv[], orders: SpeedOrder[], from: number, now = Date.now()): Speed {
  const phone = new Map(convs.map((c) => [c.id, phoneKey(c.contact_phone)])), keyOf = (id: string) => { const k = phone.get(id) || ""; return k.length === 8 ? k : id; }, by = new Map<string, Msg[]>(), paid = new Map<string, number[]>();
  for (const m of msgs) { const k = keyOf(m.conversation_id); (by.get(k) ?? by.set(k, []).get(k)!).push(m); }
  for (const o of orders) if (o.status === "paid") { const k = o.whatsapp_conversation_id && by.has(keyOf(o.whatsapp_conversation_id)) ? keyOf(o.whatsapp_conversation_id) : phoneKey(o.customer_phone); (paid.get(k) ?? paid.set(k, []).get(k)!).push(Date.parse(o.created_at)); }
  const cases: { wait: number | null; paid: boolean }[] = [];
  for (const [k, l] of by) {
    l.sort((a, b) => a.created_at.localeCompare(b.created_at)); const at = Date.parse(l[0].created_at), br = new Date(at - 3 * 3600_000);
    // Só conversa que o cliente começou, em horário comercial, sem assunto anterior e com os 15 dias completos.
    if (l[0].direction !== "in" || at < from + 7 * DAY || at > now - 15 * DAY || [0, 6].includes(br.getUTCDay()) || br.getUTCHours() < 8 || br.getUTCHours() >= 17) continue;
    const human = l.find((m) => m.direction === "out" && m.sent_by); cases.push({ wait: human ? (Date.parse(human.created_at) - at) / 60000 : null, paid: (paid.get(k) || []).some((t) => t >= at && t <= at + 15 * DAY) });
  }
  const make = (label: string, l: typeof cases): SpeedBand => { const p = l.filter((c) => c.paid).length; return { label, n: l.length, paid: p, rate: l.length >= 15 ? (p / l.length) * 100 : null }; };
  const bands = STEPS.map(([to, label], i) => make(label, cases.filter((c) => c.wait !== null && c.wait <= to && c.wait > (i ? STEPS[i - 1][0] : -1)))), a = cases.filter((c) => c.wait !== null && c.wait <= 15), b = cases.filter((c) => c.wait !== null && c.wait > 60), ok = a.length >= 20 && b.length >= 20, r = (l: typeof cases) => l.filter((c) => c.paid).length / l.length;
  const pool = ok ? r([...a, ...b]) : 0, se = ok ? Math.sqrt(pool * (1 - pool) * (1 / a.length + 1 / b.length)) : 0;
  return { bands, none: make("ninguém respondeu", cases.filter((c) => c.wait === null)), total: cases.length, fast: ok ? r(a) * 100 : null, slow: ok ? r(b) * 100 : null, sure: ok && se > 0 && r(a) - r(b) > 2 * se };
}

/* ---------- Cliente que teve problema ---------- */
export interface Trouble { person: Contact; kind: "cancelada" | "devolvida"; order: string; day: number; value: number; before: number; orders: number; note: string }
export interface Troubles { list: Trouble[]; back: number | null; sample: number }
/** Já era cliente, teve pedido cancelado ou devolvido e não comprou mais. back = quantos voltam em até 90 dias. */
export function troubled(sales: CancelSale[], contacts: Purchase[], now = new Date()): Troubles {
  const today = dayOf(now.toISOString()), known = new Map<string, Contact | null>();
  // A nota só traz o nome. Nome igual com contatos diferentes não serve para ligar.
  for (const b of buyersOf(contacts).values()) { const k = norm(b.name), had = known.get(k); if (k) known.set(k, had === undefined ? b : had && (had.phone === b.phone || had.email === b.email) ? had : null); }
  const by = new Map<string, CancelSale[]>(); for (const r of sales) { const k = norm(r.nome_cliente || r.cliente || ""); if (k && !/^(cliente|consumidor)( final)?$/.test(k) && norm(r.categoria || "") !== "interna" && !MARKET.test(r.canal || "")) (by.get(k) ?? by.set(k, []).get(k)!).push(r); }
  const list: Trouble[] = []; let n = 0, back = 0;
  for (const [k, l] of by) {
    const bad = l.filter((r) => r.status_class !== "faturada" && Number(r.valor_sem_frete) > 0).sort((a, b) => b.data_pedido.localeCompare(a.data_pedido)), good = l.filter((r) => r.status_class === "faturada" && Number(r.valor_sem_frete) > 0).map((r) => ({ d: dayOf(r.data_pedido), v: Number(r.valor_sem_frete), o: r.numero_pedido })); if (!bad.length) continue;
    const x = bad[0], day = dayOf(x.data_pedido), prior = good.filter((g) => g.d < day - 3), after = good.filter((g) => g.d >= day - 3); if (!prior.length) continue;
    // Nota refeita em até 3 dias é troca de documento, não problema.
    const redone = after.some((g) => g.d <= day + 3); if (!redone && today - day >= 90) { n++; if (after.some((g) => g.d <= day + 90)) back++; }
    if (after.length || today - day < 3 || today - day > 180) continue;
    const c = known.get(k); list.push({ person: { key: k, name: String(x.nome_cliente || x.cliente || "").trim(), phone: c?.phone || "", email: c?.email || "", seller: c?.seller || String(x.vendedora || "").trim() }, kind: x.status_class as Trouble["kind"], order: x.numero_pedido, day, value: Number(x.valor_sem_frete), before: prior.reduce((a, g) => a + g.v, 0), orders: new Set(prior.map((g) => g.o)).size, note: String(x.observacoes || "").trim() });
  }
  return { list: list.sort((a, b) => b.before - a.before), back: n >= 20 ? (back / n) * 100 : null, sample: n };
}

/* ---------- Leituras por produto ---------- */
export type Item = ItemRow & { data_pedido: string; quantidade: number | null };
interface Line { key: string; name: string; phone: string; email: string; sku: string; product: string; value: number; qty: number; day: number }
const linesOf = (rows: Item[]): Line[] => withCustomerKeys(rows.map((r) => ({ key: "", name: String(r.cliente || "").trim(), phone: String(r.customer_phone || ""), email: String(r.customer_email || "").trim().toLowerCase(), sku: String(r.sku || "").trim(), product: String(r.descricao || "").trim(), value: Number(r.valor_faturavel) || 0, qty: Number(r.quantidade) || 0, day: dayOf(r.data_pedido) }))).filter((r) => r.key && r.value > 0 && Number.isFinite(r.day) && !MARKETPLACE.test(r.email));
const group = <T,>(l: T[], f: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of l) { const k = f(x); (m.get(k) ?? m.set(k, []).get(k)!).push(x); } return m; };
const personOf = (key: string, l: Line[], known: Map<string, Contact>): { person: Contact; mine: boolean } => { const email = l.find((r) => r.email)?.email || "", phone = l.map((r) => cleanPhone(r.phone)).find(Boolean) || "", c = known.get(email) ?? known.get(phone); return { person: { key, name: l.find((r) => r.name)?.name || "", phone, email, seller: c?.seller || "" }, mine: !!c }; };

export interface Bulk { person: Contact; product: string; qty: number; usual: number; last: number; times: number; year: number }
/** Quem leva de uma vez muito mais unidades que o normal daquele produto: revenda, obra ou empresa. */
export function bulkBuyers(rows: Item[], contacts: Purchase[], own: boolean, now = new Date()): Bulk[] {
  const today = dayOf(now.toISOString()), lines = linesOf(rows), known = knownBy(contacts), days = [...group(lines.filter((r) => r.sku && r.qty > 0), (r) => `${r.key}|${r.sku}|${r.day}`).values()].map((l) => ({ ...l[0], qty: l.reduce((a, r) => a + r.qty, 0) }));
  const usual = new Map([...group(days, (d) => d.sku)].filter(([, l]) => new Set(l.map((d) => d.key)).size >= 8).map(([k, l]) => [k, median(l.map((d) => d.qty))!])), all = group(lines, (r) => r.key), out: Bulk[] = [];
  for (const [key, l] of group(days.filter((d) => usual.has(d.sku) && d.day > today - 365 && d.qty >= Math.max(5, usual.get(d.sku)! * 5)), (d) => d.key)) {
    const mine = all.get(key)!, p = personOf(key, mine, known), last = mine.reduce((a, r) => Math.max(a, r.day), 0); if ((own && !p.mine) || today - last < 20) continue;
    const top = l.reduce((a, d) => (d.qty / usual.get(d.sku)! > a.qty / usual.get(a.sku)! ? d : a));
    out.push({ person: p.person, product: top.product, qty: top.qty, usual: usual.get(top.sku)!, last, times: new Set(l.map((d) => d.day)).size, year: mine.filter((r) => r.day > today - 365).reduce((a, r) => a + r.value, 0) });
  }
  return out.sort((a, b) => b.year - a.year);
}

export interface Swap { person: Contact; family: string; product: string; last: number; since: number; value: number }
export interface SwapRule { family: string; from: number; usual: number; to: number; buyers: number; rate: number; sample: number }
/** Prazo de troca aprendido com quem comprou o mesmo tipo de novo, e quem está chegando nele sem ter ritmo próprio. */
export function replaceTime(rows: Item[], contacts: Purchase[], own: boolean, now = new Date()): { rules: SwapRule[]; list: Swap[] } {
  const today = dayOf(now.toISOString()), lines = linesOf(rows).map((r) => ({ ...r, f: familyOf(r.product) })).filter((r) => r.f), known = knownBy(contacts), rules: SwapRule[] = [], list: Swap[] = [];
  for (const [family, fl] of group(lines, (r) => r.f)) {
    const people = [...group(fl, (r) => r.key)].map(([key, l]) => ({ key, l, days: [...new Set(l.map((r) => r.day))].sort((a, b) => a - b) }));
    // Compra repetida em menos de 60 dias é complemento do mesmo pedido, não troca.
    const gaps = people.map((p) => p.days.slice(1).map((d, i) => d - p.days[i]).find((g) => g >= 60)).filter((g): g is number => !!g).sort((a, b) => a - b); if (gaps.length < 15) continue;
    const at = (q: number) => gaps[Math.floor((gaps.length - 1) * q)], from = at(0.25), to = at(0.75), old = people.filter((p) => today - p.days[0] >= to), rate = old.length ? (old.filter((p) => p.days.some((d) => d - p.days[0] >= 60 && d - p.days[0] <= to)).length / old.length) * 100 : 0;
    if (old.length < 30) continue; rules.push({ family, from, usual: at(0.5), to, buyers: gaps.length, rate, sample: old.length });
    for (const p of people) { const last = p.days[p.days.length - 1], since = today - last; if (p.days.length > 2 || since < from || since > to) continue; const w = personOf(p.key, p.l, known); if (own && !w.mine) continue; const x = p.l.filter((r) => r.day === last); list.push({ person: w.person, family, product: x[0].product, last, since, value: x.reduce((a, r) => a + r.value, 0) }); }
  }
  const rate = new Map(rules.map((r) => [r.family, r.rate])); return { rules: rules.sort((a, b) => b.rate - a.rate), list: list.sort((a, b) => b.value * rate.get(b.family)! - a.value * rate.get(a.family)!) };
}

/* ---------- Próximas 4 semanas ---------- */
export interface Coming { person: Contact; next: number; every: number; value: number; week: number; product: string; orders: number }
export const comingAt = (buyers: Iterable<ReturnType<typeof buyersOf> extends Map<string, infer B> ? B : never>, at: number): Coming[] => {
  const out: Coming[] = [];
  for (const b of buyers) {
    const n = b.days.filter((d) => d <= at).length; if (n < 3 || MARKETPLACE.test(b.email)) continue;
    const days = b.days.slice(Math.max(0, n - 6), n), gaps = days.slice(1).map((d, i) => d - days[i]), every = Math.round(avg(gaps)), next = days[days.length - 1] + every; if (every < 7 || every > 200 || next <= at || next > at + 28) continue;
    out.push({ person: b, next, every, value: avg(b.values.slice(Math.max(0, n - 3), n)), week: Math.ceil((next - at) / 7), product: b.product, orders: n });
  }
  return out;
};
/** Quem deve comprar em cada uma das próximas 4 semanas, pelo ritmo de cada cliente, e quanto a mesma conta acertou nos últimos meses. */
export function nextWeeks(rows: Purchase[], now = new Date()): { list: Coming[]; hit: number | null; sample: number } {
  const today = dayOf(now.toISOString()), map = buyersOf(rows), buyers = [...map.values()]; let n = 0, hit = 0;
  for (const back of [28, 56, 84, 112, 140, 168]) for (const c of comingAt(buyers, today - back)) { n++; if (map.get(c.person.key)!.days.some((d) => d > today - back && d <= today - back + 28)) hit++; }
  return { list: comingAt(buyers, today).sort((a, b) => a.week - b.week || b.value - a.value), hit: n >= 30 ? (hit / n) * 100 : null, sample: n };
}
