import { cleanPhone, withCustomerKeys } from "@/lib/customer-segments";
import { HORIZON, MARKETPLACE, chance, cutsUntil, dayOf, enoughHistory, learn, momentOf, type Buyer, type Model, type Moment } from "../../../supabase/functions/_shared/recovery";
import type { ItemRow } from "./crossSell";
import { isOut, type SiteNow } from "./cartProducts";
import { skuKey } from "./lot8";

/**
 * O próximo pedido de cada cliente, antes de ele pedir: produtos, quantidade, data e valor.
 * A mesma conta roda em datas passadas só com o que se sabia até ali, para mostrar quanto ela acerta nesta loja.
 */
export type SoldRow = ItemRow & { data_pedido: string; quantidade: number | null };
interface Line { sku: string; name: string; days: number[]; qty: number[]; value: number[] }
export interface Shopper extends Buyer { lines: Line[] }
export interface NextItem { sku: string; name: string; qty: number; value: number; p: number; times: number }
export interface NextOrder { key: string; name: string; phone: string; email: string; p: number; /** Dia provável; null sem ritmo conhecido. */ on: number | null; orders: number; since: number; items: NextItem[]; value: number; expected: number }

/** Compras por cliente e produto. Dois lançamentos no mesmo dia são um pedido só. */
export function shoppersOf(rows: SoldRow[]): Shopper[] {
  const list = withCustomerKeys(rows.map((r) => ({ key: "", name: String(r.cliente || "").trim(), phone: String(r.customer_phone || ""), email: String(r.customer_email || "").trim().toLowerCase(), r })));
  const by = new Map<string, { s: Shopper; days: Map<number, number>; lines: Map<string, { name: string; days: Map<number, [number, number]> }> }>();
  for (const x of list) {
    const d = dayOf(x.r.data_pedido), sku = skuKey(x.r.sku), v = Number(x.r.valor_faturavel) || 0; if (!Number.isFinite(d) || v <= 0 || MARKETPLACE.test(x.email)) continue;
    let g = by.get(x.key); if (!g) by.set(x.key, g = { s: { key: x.key, name: "", phone: "", email: "", seller: "", product: "", sku: "", days: [], values: [], lines: [] }, days: new Map(), lines: new Map() });
    g.s.name ||= x.name; g.s.phone ||= cleanPhone(x.phone); g.s.email ||= x.email; g.days.set(d, (g.days.get(d) || 0) + v); if (!sku) continue;
    let l = g.lines.get(sku); if (!l) g.lines.set(sku, l = { name: String(x.r.descricao || "").trim() || sku, days: new Map() }); const q = l.days.get(d) ?? [0, 0]; l.days.set(d, [q[0] + (Number(x.r.quantidade) || 1), q[1] + v]);
  }
  return [...by.values()].map(({ s, days, lines }) => { for (const [d, v] of [...days].sort((a, b) => a[0] - b[0])) { s.days.push(d); s.values.push(v); } s.lines = [...lines].map(([sku, l]) => { const o = [...l.days].sort((a, b) => a[0] - b[0]); return { sku, name: l.name, days: o.map((x) => x[0]), qty: o.map((x) => x[1][0]), value: o.map((x) => x[1][1]) }; }); return s; });
}

const upTo = (days: number[], at: number) => { let n = days.length; while (n && days[n - 1] > at) n--; return n; };
/** Quanto cada produto costuma ser recomprado, só com o que se sabia na data. */
function tiersAt(all: Shopper[], at: number): Map<string, string> {
  const m = new Map<string, [number, number]>(), out = new Map<string, string>();
  for (const s of all) for (const l of s.lines) { const n = upTo(l.days, at); if (!n) continue; const x = m.get(l.sku) ?? [0, 0]; x[0]++; if (n > 1) x[1]++; m.set(l.sku, x); }
  for (const [k, [n, again]] of m) out.set(k, n < 10 ? "?" : again / n < 0.05 ? "a" : again / n < 0.15 ? "b" : again / n < 0.3 ? "c" : "d"); return out;
}
const lineMoment = (l: Line, at: number, tier: Map<string, string>): Moment | null => { const x = momentOf({ days: l.days, values: l.value } as Buyer, at); if (!x) return null; const t = tier.get(l.sku) || "?"; return { ...x, group: `${x.group}|${t}`, cell: `${x.cell}|${t}` }; };
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;

export interface Learned { buyer: Model; item: Model; tiers: Map<string, string> }
/** Aprende só com datas cujo resultado já era conhecido em `at`. null quando a loja tinha pouco histórico. */
export function learnAt(all: Shopper[], at: number): Learned | null {
  const first = all.reduce((a, s) => Math.min(a, s.days[0]), Infinity), cuts = cutsUntil(at - HORIZON, first).slice(0, 6); if (!cuts.length) return null;
  const buyer = learn(all, cuts), item: Model = { cells: new Map(), groups: new Map(), all: { n: 0, hits: 0 }, factor: 1 }, add = (m: Model["cells"], k: string, hit: boolean) => { const t = m.get(k) ?? { n: 0, hits: 0 }; t.n++; if (hit) t.hits++; m.set(k, t); }, seen: [Moment, number][] = [];
  for (const cut of cuts) { const tiers = tiersAt(all, cut); for (const s of all) for (const l of s.lines) { const x = lineMoment(l, cut, tiers); if (!x) continue; let got = 0; l.days.forEach((d, i) => { if (d > cut && d <= cut + HORIZON) got += l.value[i]; }); add(item.cells, x.cell, got > 0); add(item.groups, x.group, got > 0); item.all.n++; if (got > 0) item.all.hits++; seen.push([x, got]); } }
  if (!enoughHistory(buyer) || item.all.hits < 10) return null;
  let want = 0, real = 0; for (const [x, got] of seen) { want += chance(item, x) * x.ticket; real += got; } if (want > 0 && real > 0) item.factor = Math.min(2, Math.max(0.5, real / want));
  return { buyer, item, tiers: tiersAt(all, at) };
}

export const MAX_ITEMS = 6, MAX_ORDERS = 200;
/** Quem tem pelo menos o dobro da chance comum de comprar em 30 dias, com o pedido provável montado. */
export function ordersAt(all: Shopper[], at: number, m: Learned): NextOrder[] {
  const base = m.buyer.all.hits / m.buyer.all.n, out: NextOrder[] = [];
  for (const s of all) {
    if (!s.phone && !s.email) continue; const x = momentOf(s, at); if (!x) continue; const p = chance(m.buyer, x); if (p < 2 * base) continue;
    const items = s.lines.flatMap((l): NextItem[] => { const y = lineMoment(l, at, m.tiers); if (!y) return []; const n = upTo(l.days, at), from = Math.max(0, n - 3); return [{ sku: l.sku, name: l.name, qty: Math.max(1, Math.round(mean(l.qty.slice(from, n)))), value: mean(l.value.slice(from, n)), p: Math.min(p, chance(m.item, y)), times: n }]; }).sort((a, b) => b.p - a.p || b.value - a.value);
    // Produto com chance muito menor que o principal não entra: encheria o pedido de palpite.
    const list = items.filter((i) => i.p >= items[0].p * 0.4).slice(0, MAX_ITEMS); if (!list.length) continue;
    const n = upTo(s.days, at), on = n >= 3 && x.rhythm ? Math.round(s.days[n - 1] + x.rhythm) : null;
    out.push({ key: s.key, name: s.name, phone: s.phone, email: s.email, p, on, orders: n, since: x.since, items: list, value: list.reduce((a, i) => a + i.value, 0), expected: list.reduce((a, i) => a + i.p * i.value, 0) * m.item.factor });
  }
  return out.sort((a, b) => b.expected - a.expected).slice(0, MAX_ORDERS);
}

export type Fate = "comprou" | "depois" | "nunca";
export interface Checked { order: NextOrder; fate: Fate; /** Primeira compra depois da data. */ day: number | null; spent: number; same: boolean }
export interface Trip { at: number; list: Checked[]; hits: number; same: number; eligible: number; eligibleHits: number; expected: number; real: number }
/** Volta a uma data, monta os pedidos sem olhar para a frente e confere com o que aconteceu. */
export function travel(all: Shopper[], at: number): Trip | null {
  const m = learnAt(all, at); if (!m) return null; const by = new Map(all.map((s) => [s.key, s])), end = at + HORIZON, t: Trip = { at, list: [], hits: 0, same: 0, eligible: 0, eligibleHits: 0, expected: 0, real: 0 };
  for (const s of all) if ((s.phone || s.email) && momentOf(s, at)) { t.eligible++; if (s.days.some((d) => d > at && d <= end)) t.eligibleHits++; }
  for (const order of ordersAt(all, at, m)) {
    const s = by.get(order.key)!, day = s.days.find((d) => d > at) ?? null, fate: Fate = day === null ? "nunca" : day <= end ? "comprou" : "depois", mine = new Set(order.items.map((i) => i.sku));
    let real = 0; for (const l of s.lines) if (mine.has(l.sku)) l.days.forEach((d, i) => { if (d > at && d <= end) real += l.value[i]; });
    if (fate === "comprou") { t.hits++; if (real > 0) t.same++; } t.expected += order.expected; t.real += real;
    t.list.push({ order, fate, day, same: real > 0, spent: s.days.reduce((a, d, i) => (d > at && d <= end ? a + s.values[i] : a), 0) });
  }
  return t;
}
export interface Score { trips: number; pointed: number; hits: number; rate: number; common: number; same: number; expected: number; real: number; sure: boolean }
/** Soma as viagens. `sure`: a diferença para um cliente qualquer dificilmente é acaso. */
export function scoreOf(trips: Trip[]): Score | null {
  const sum = (f: (t: Trip) => number) => trips.reduce((a, t) => a + f(t), 0), pointed = sum((t) => t.list.length), rest = sum((t) => t.eligible) - pointed, hits = sum((t) => t.hits); if (pointed < 20 || rest < 20) return null;
  const rate = hits / pointed, common = (sum((t) => t.eligibleHits) - hits) / rest, all = sum((t) => t.eligibleHits) / (pointed + rest), z = (rate - common) / Math.sqrt(all * (1 - all) * (1 / pointed + 1 / rest) || 1);
  return { trips: trips.length, pointed, hits, rate, common, same: hits ? sum((t) => t.same) / hits : 0, expected: sum((t) => t.expected), real: sum((t) => t.real), sure: z >= 1.96 };
}

export interface Short { sku: string; name: string; people: number; qty: number; value: number; stock: number }
/** Produtos dos pedidos previstos que o site não tem para vender hoje. */
export function shortages(orders: NextOrder[], cat: SiteNow): Short[] {
  const m = new Map<string, Short>();
  for (const o of orders) for (const i of o.items) if (isOut(i.sku, cat)) { const s = m.get(i.sku) ?? { sku: i.sku, name: i.name, people: 0, qty: 0, value: 0, stock: cat.qty.get(i.sku) || 0 }; s.people++; s.qty += i.p * i.qty; s.value += i.p * i.value; m.set(i.sku, s); }
  return [...m.values()].sort((a, b) => b.value - a.value);
}

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** Texto do pedido para a pessoa revisar e enviar. Preço só quando o site tem; produto em falta não é oferecido. */
export function orderText(o: NextOrder, cat: SiteNow | null): string {
  const has = cat ? o.items.filter((i) => !isOut(i.sku, cat)) : o.items, out = o.items.filter((i) => !has.includes(i)), price = (i: NextItem) => cat?.price.get(i.sku) || 0, all = has.length > 0 && has.every((i) => price(i) > 0);
  if (!has.length) return `Está chegando a hora do seu próximo pedido. O que você costuma levar (${out.map((i) => i.name).join(", ")}) está sem estoque no momento. Posso avisar quando voltar ou indicar um parecido?`;
  return `Para adiantar, listei o que você costuma levar:\n\n${has.map((i) => `${i.qty}x ${i.name}${price(i) ? `: ${money(price(i))} cada` : ""}`).join("\n")}${all ? `\n\nTotal hoje no site: ${money(has.reduce((a, i) => a + i.qty * price(i), 0))}, sem o frete.` : ""}\n\n${out.length ? `${out.map((i) => i.name).join(", ")}: sem estoque no momento. Posso avisar quando voltar.\n\n` : ""}Está certo assim ou quer mudar a quantidade? O frete é calculado no site, pelo seu CEP.`;
}
