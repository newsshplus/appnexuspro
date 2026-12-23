import { cleanPhone } from "@/lib/customer-segments";
import { MARKETPLACE, buyersOf, dayOf, type Buyer, type Purchase } from "../../../supabase/functions/_shared/recovery";
import { familyOf } from "./crossSell";
import { median } from "./responseTimes";

const DAY = 86400_000, SHRINK = 10;
/* ---------- Clientes da época ---------- */
export interface Seasonal { key: string; name: string; phone: string; email: string; seller: string; product: string; years: 1 | 2; value: number; last: number }
export interface Season { list: Seasonal[]; rate: number | null; base: number | null; sample: number }
const AHEAD = 45, BACK = 10, FEW = 4;
const within = (b: Buyer, from: number, to: number) => b.days.reduce<number[]>((a, d, i) => (d >= from && d <= to ? [...a, b.values[i]] : a), []);
/** Quem comprou nesta mesma época do ano e ainda não voltou. Quem compra o ano todo fica fora: para esse, a data não diz nada. */
export function seasonal(rows: Purchase[], now = new Date()): Season {
  const today = dayOf(now.toISOString()), buyers = [...buyersOf(rows).values()].filter((b) => !MARKETPLACE.test(b.email)), first = buyers.reduce((a, b) => Math.min(a, b.days[0]), Infinity), full = first <= today - 730 - BACK;
  const hit = (b: Buyer, n: number) => within(b, today - 365 * n - BACK, today - 365 * n + AHEAD), few = (b: Buyer, n: number) => within(b, today - 365 * n - BACK - 180, today - 365 * n + AHEAD + 130).length <= FEW;
  const list = buyers.flatMap((b): Seasonal[] => { const a = hit(b, 1), c = full ? hit(b, 2) : []; if (!a.length || !few(b, 1) || within(b, today - 60, today).length) return []; const v = [...a, ...c]; return [{ key: b.key, name: b.name, phone: b.phone, email: b.email, seller: b.seller, product: b.product, years: c.length ? 2 : 1, value: v.reduce((x, y) => x + y, 0) / (c.length ? 2 : 1), last: b.days[b.days.length - 1] }]; });
  // A prova: de quem comprou nesta época há dois anos, quantos repetiram no ano passado, contra os demais clientes daquele ano. Só conta quem hoje também entraria na lista.
  let n = 0, back = 0, m = 0, other = 0;
  if (full) for (const b of buyers) { if (!few(b, 2) || !within(b, today - 1095, today - 730 + AHEAD).length || within(b, today - 425, today - 365 - BACK - 1).length) continue; const again = hit(b, 1).length > 0; if (hit(b, 2).length) { n++; if (again) back++; } else { m++; if (again) other++; } }
  return { list: list.sort((a, b) => b.years - a.years || b.value - a.value), rate: n >= 20 ? (back / n) * 100 : null, base: n >= 20 && m >= 20 ? (other / m) * 100 : null, sample: n };
}

/* ---------- Negociações: orçamentos do mesmo cliente contam uma vez ---------- */
export interface QuoteItem { sku?: string; name?: string; quantity?: number; unit_price?: number | null; discount_percent?: number | null }
export interface Quote { id: string; created_at: string; paid_at?: string | null; status: string; seller_id: string | null; seller_name: string | null; customer_name: string | null; customer_email: string | null; customer_phone: string | null; subtotal: number | null; discount_value: number | null; shipping_value: number | null; total_value: number | null; payment_mode: string | null; items: QuoteItem[] | null; whatsapp_conversation_id: string | null; lost_reason?: string | null }
export interface Deal { who: string; quote: Quote; start: number; paid: boolean; paidAt: number | null; closed: boolean; lost: string; conversations: string[] }
/** Refazer o orçamento não é perder uma venda: até 15 dias entre um e outro é a mesma negociação. Vale o pago ou, sem ele, o mais novo. */
export function deals(quotes: Quote[], now = Date.now()): Deal[] {
  const by = new Map<string, Quote[]>();
  for (const q of quotes) { if (q.status === "draft" || !Number.isFinite(Date.parse(q.created_at))) continue; const k = cleanPhone(q.customer_phone) || String(q.customer_email || "").trim().toLowerCase() || q.id; (by.get(k) ?? by.set(k, []).get(k)!).push(q); }
  const out: Deal[] = [];
  for (const [who, list] of by) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at)); let g: Quote[] = [];
    const end = () => { if (!g.length) return; const p = g.find((q) => q.status === "paid"), q = p ?? g[g.length - 1], start = Date.parse(g[0].created_at); out.push({ who, quote: q, start, paid: !!p, paidAt: p ? Date.parse(p.paid_at || p.created_at) : null, closed: !!p || now - Date.parse(q.created_at) >= 30 * DAY || ["canceled", "expired"].includes(q.status) || !!q.lost_reason, lost: q.lost_reason || "", conversations: [...new Set(g.map((x) => x.whatsapp_conversation_id).filter((x): x is string => !!x))] }); g = []; };
    for (const q of list) { if (g.length && (g.some((x) => x.status === "paid") || Date.parse(q.created_at) - Date.parse(g[g.length - 1].created_at) > 15 * DAY)) end(); g.push(q); }
    end();
  }
  return out;
}
const share = (l: Deal[]) => (l.length ? (l.filter((d) => d.paid).length / l.length) * 100 : 0);

/* ---------- Frete e fechamento ---------- */
export const freightPct = (q: Quote) => { const goods = Number(q.total_value || 0) - Number(q.shipping_value || 0), f = Number(q.shipping_value || 0); return f > 0 && goods > 0 ? (f / goods) * 100 : null; };
const BANDS: [number, number, string][] = [[0, 5, "até 5%"], [5, 10, "5% a 10%"], [10, 15, "10% a 15%"], [15, 25, "15% a 25%"], [25, Infinity, "mais de 25%"]];
export interface FreightBand { label: string; from: number; n: number; rate: number | null; small: number | null; large: number | null }
export interface Freight { bands: FreightBand[]; middle: number; limit: number | null; drop: number; none: number; open: { deal: Deal; pct: number }[] }
/** Em que peso de frete a venda deixa de fechar. Pequenos e grandes ficam separados, porque pedido pequeno sempre tem frete pesado. */
export function freightEffect(list: Deal[], now = Date.now()): Freight | null {
  const done = list.filter((d) => d.closed && freightPct(d.quote) !== null), MIN = 10; if (done.length < 30) return null;
  const middle = median(done.map((d) => Number(d.quote.total_value)))!, of = (l: Deal[]) => (l.length >= MIN ? share(l) : null);
  const bands = BANDS.map(([a, b, label]) => { const l = done.filter((d) => { const p = freightPct(d.quote)!; return p >= a && p < b; }); return { label, from: a, n: l.length, rate: of(l), small: of(l.filter((d) => Number(d.quote.total_value) <= middle)), large: of(l.filter((d) => Number(d.quote.total_value) > middle)) }; });
  let limit: number | null = null, drop = 0;
  for (const [a] of BANDS.slice(1)) {
    const below = done.filter((d) => freightPct(d.quote)! < a), above = done.filter((d) => freightPct(d.quote)! >= a); if (below.length < 15 || above.length < 15) continue;
    // Ajusta pelo tamanho do pedido: compara pequeno com pequeno e grande com grande.
    let gap = 0, w = 0, vr = 0; for (const big of [false, true]) { const x = below.filter((d) => Number(d.quote.total_value) > middle === big), y = above.filter((d) => Number(d.quote.total_value) > middle === big); if (x.length < 5 || y.length < 5) continue; const p = share(x) / 100, q = share(y) / 100, all = (p * x.length + q * y.length) / (x.length + y.length); gap += (p - q) * y.length; vr += all * (1 - all) * (1 / x.length + 1 / y.length) * y.length ** 2; w += y.length; }
    if (!w) continue; const d = gap / w, se = Math.sqrt(vr) / w; if (d >= 0.05 && d > 2 * se && d * 100 > drop) { limit = a; drop = d * 100; }
  }
  const open = limit === null ? [] : list.filter((d) => !d.closed).map((deal) => ({ deal, pct: freightPct(deal.quote) ?? 0 })).filter((x) => x.pct >= limit!).sort((a, b) => Number(b.deal.quote.total_value) - Number(a.deal.quote.total_value));
  return { bands, middle, limit, drop, none: list.filter((d) => d.closed && freightPct(d.quote) === null).length, open: open.filter((x) => now - x.deal.start < 45 * DAY) };
}

/* ---------- Quem vende melhor o quê ---------- */
export interface Skill { seller: string; n: number; won: number; rate: number; adjusted: number }
export interface Specialty { family: string; n: number; rate: number; sellers: Skill[]; best: Skill | null }
const mainFamily = (q: Quote) => { let v = -1, f = ""; for (const i of q.items || []) { const x = Number(i.unit_price || 0) * Number(i.quantity || 1); if (x > v) { v = x; f = familyOf(i.name); } } return f; };
/** Conversão por tipo de produto e vendedor. Poucos casos são puxados para a média do time, para sorte não virar talento. */
export function specialties(list: Deal[], names: Map<string, string> = new Map()): Specialty[] {
  const by = new Map<string, Map<string, Deal[]>>();
  for (const d of list) { const f = mainFamily(d.quote), id = d.quote.seller_id; if (!d.closed || !f || !id) continue; const m = by.get(f) ?? by.set(f, new Map()).get(f)!; (m.get(id) ?? m.set(id, []).get(id)!).push(d); }
  return [...by].map(([family, m]): Specialty => {
    const all = [...m.values()].flat(), rate = share(all), sellers = [...m].filter(([, l]) => l.length >= 5).map(([id, l]): Skill => { const won = l.filter((d) => d.paid).length; return { seller: names.get(id) || l[0].quote.seller_name || "Vendedor", n: l.length, won, rate: share(l), adjusted: ((won + (SHRINK * rate) / 100) / (l.length + SHRINK)) * 100 }; }).sort((a, b) => b.adjusted - a.adjusted);
    return { family, n: all.length, rate, sellers, best: sellers.length > 1 && sellers[0].n >= 8 && sellers[0].adjusted >= rate * 1.15 && sellers[0].adjusted > sellers[1].adjusted ? sellers[0] : null };
  }).filter((s) => s.n >= 15 && s.sellers.length > 1).sort((a, b) => b.n - a.n);
}

/* ---------- Quantas vezes insistir ---------- */
export interface OutMsg { conversation_id: string; created_at: string }
export interface Touched { deal: Deal; days: number; last: number }
export interface Persistence { won: number; upTo: number[]; lost: number; lostEarly: number; lostValue: number; enough: number | null; open: Touched[] }
const brDay = (t: number) => Math.floor((t - 3 * 3600_000) / DAY);
/** Em quantos dias diferentes uma pessoa falou com o cliente depois do orçamento: até pagar ou, sem venda, até 30 dias. */
export function persistence(list: Deal[], msgs: OutMsg[], now = Date.now()): Persistence {
  const by = new Map<string, number[]>(); for (const m of msgs) (by.get(m.conversation_id) ?? by.set(m.conversation_id, []).get(m.conversation_id)!).push(Date.parse(m.created_at));
  const touched = list.filter((d) => d.conversations.length).map((deal): Touched => { const from = brDay(deal.start), end = deal.paidAt ?? Math.min(now, deal.start + 30 * DAY), t = deal.conversations.flatMap((c) => by.get(c) || []).filter((x) => brDay(x) >= from && x <= end); return { deal, days: new Set(t.map(brDay)).size, last: t.length ? Math.max(...t) : 0 }; }).filter((x) => x.days > 0);
  const won = touched.filter((x) => x.deal.paid), lost = touched.filter((x) => !x.deal.paid && x.deal.closed), upTo = [1, 2, 3, 4, 5].map((n) => (won.length ? (won.filter((x) => x.days <= n).length / won.length) * 100 : 0)), at = upTo.findIndex((p) => p >= 80);
  const enough = won.length >= 20 ? (at < 0 ? 5 : at + 1) : null, early = enough === null ? [] : lost.filter((x) => x.days < enough);
  const open = enough === null ? [] : touched.filter((x) => !x.deal.closed && x.days < enough && now - x.last >= 2 * DAY).sort((a, b) => Number(b.deal.quote.total_value) - Number(a.deal.quote.total_value));
  return { won: won.length, upTo, lost: lost.length, lostEarly: early.length, lostValue: early.reduce((a, x) => a + Number(x.deal.quote.total_value || 0), 0), enough, open };
}

/* ---------- Orçamentos para reabrir ---------- */
export interface Reopen { deal: Deal; kind: "preco" | "estoque"; item: string; was: number; now: number; saving: number; days: number }
export interface Stocked { price: Map<string, number>; qty: Map<string, number> }
export const skuKey = (s: unknown) => String(s ?? "").trim().toUpperCase();
/** Só entra com um motivo novo e verdadeiro: o preço do site caiu abaixo do que foi oferecido, ou o produto que faltava voltou. */
export function reopen(list: Deal[], cat: Stocked, sales: { phone: string; email: string; date: string }[], now = Date.now()): Reopen[] {
  const bought = new Map<string, number>(); for (const s of sales) for (const k of [cleanPhone(s.phone), s.email.trim().toLowerCase()]) if (k) bought.set(k, Math.max(bought.get(k) ?? 0, Date.parse(s.date)));
  const newest = new Map<string, Deal>(); for (const d of list) if (!newest.has(d.who) || d.start > newest.get(d.who)!.start) newest.set(d.who, d);
  const out: Reopen[] = [];
  for (const d of newest.values()) {
    const q = d.quote, made = Date.parse(q.created_at), age = Math.floor((now - made) / DAY); if (d.paid || age < 7 || age > 365) continue;
    if ([cleanPhone(q.customer_phone), String(q.customer_email || "").trim().toLowerCase()].some((k) => k && (bought.get(k) ?? 0) >= made - DAY)) continue;
    const vista = q.payment_mode === "vista" ? 0.9 : 1, items = (q.items || []).map((i) => { const k = skuKey(i.sku), n = Number(i.quantity) || 1, offered = (Number(i.unit_price) || 0) * (1 - (Number(i.discount_percent) || 0) / 100), price = (cat.price.get(k) ?? 0) * vista; return { name: String(i.name || i.sku || ""), n, offered, price, stock: cat.qty.get(k) ?? 0 }; });
    if (!items.length) continue; const main = [...items].sort((a, b) => b.offered * b.n - a.offered * a.n)[0], total = (f: "offered" | "price") => items.reduce((a, i) => a + i[f] * i.n, 0), ready = items.every((i) => i.stock >= i.n), priced = items.every((i) => i.price > 0 && i.offered > 0), saving = priced ? total("offered") - total("price") : 0, common = { deal: d, item: main.name, was: total("offered"), now: total("price"), days: age };
    if (d.lost === "Sem estoque") { if (ready) out.push({ ...common, kind: "estoque", saving: Math.max(0, saving) }); }
    else if (ready && priced && saving >= total("offered") * 0.03) out.push({ ...common, kind: "preco", saving });
  }
  return out.sort((a, b) => Number(b.deal.quote.total_value) - Number(a.deal.quote.total_value));
}
