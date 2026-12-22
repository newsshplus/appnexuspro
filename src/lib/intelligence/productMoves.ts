import { familyOf } from "./crossSell";
import { termKey, type StoreTerm } from "./searchMisses";
import { withCustomerKeys } from "@/lib/customer-segments";
import { MARKETPLACE, dayOf } from "../../../supabase/functions/_shared/recovery";

export interface SoldRow { sku: string | null; descricao: string | null; data_pedido: string; quantidade: number | null; valor_faturavel: number | null; cliente: string | null; customer_email: string | null; customer_phone: string | null }
const id = (s: unknown) => String(s ?? "").trim(), WINDOW = 90, YEAR = 364;

export interface Losing { sku: string; name: string; before: number; expected: number; now: number; lost: number; priceBefore: number; priceNow: number | null; stock: number | null; hint: string }
/**
 * Produtos que caíram além da época do ano e do movimento da loja: compara com os mesmos 90 dias do ano passado, corrigidos
 * pela variação geral. Só entra queda maior que o acaso explicaria (2 desvios de Poisson).
 */
export function losingProducts(rows: SoldRow[], stock: Map<string, number | null>, now = new Date()): { list: Losing[]; market: number | null } {
  const today = dayOf(now.toISOString()), m = new Map<string, { name: string; a: number; av: number; b: number; bv: number }>(); let oldest = Infinity, ta = 0, tb = 0;
  for (const r of rows) {
    const d = dayOf(r.data_pedido), sku = id(r.sku), q = Number(r.quantidade) || 0, v = Number(r.valor_faturavel) || 0; if (!sku || !(q > 0)) continue;
    oldest = Math.min(oldest, d);
    const g = m.get(sku) ?? { name: "", a: 0, av: 0, b: 0, bv: 0 }; g.name ||= id(r.descricao);
    if (d > today - WINDOW && d <= today) { g.a += q; g.av += v; ta += q; } else if (d > today - YEAR - WINDOW && d <= today - YEAR) { g.b += q; g.bv += v; tb += q; }
    m.set(sku, g);
  }
  if (oldest > today - YEAR - WINDOW + 7 || tb < 30) return { list: [], market: null };
  const market = Math.min(3, Math.max(0.33, ta / tb)), list: Losing[] = [];
  for (const [sku, g] of m) {
    const expected = g.b * market; if (g.b < 6 || g.a >= expected * 0.6 || expected - g.a <= 2 * Math.sqrt(expected)) continue;
    const priceBefore = g.bv / g.b, priceNow = g.a ? g.av / g.a : null, st = stock.get(sku) ?? null, up = priceNow && priceBefore ? priceNow / priceBefore - 1 : 0;
    list.push({ sku, name: g.name || sku, before: g.b, expected, now: g.a, lost: (expected - g.a) * priceBefore, priceBefore, priceNow, stock: st,
      hint: st !== null && st <= 0 ? "Está sem estoque" : up > 0.1 ? `Preço subiu ${Math.round(up * 100)}%` : !g.a ? "Não vendeu nada: confira se está visível no site" : up < -0.1 ? "Caiu mesmo mais barato: compare com concorrentes" : "Preço e estoque normais: confira página, anúncio e concorrentes" });
  }
  return { list: list.sort((a, b) => b.lost - a.lost), market };
}

export interface Prospect { name: string; phone: string; email: string; bought: string; at: string; total: number }
const words = (s: string) => new Set(termKey(s).split(" ").filter((w) => w.length > 2));
/** Para cada produto parado, quem já comprou algo do mesmo tipo e ainda não tem este. Quem levou o mais parecido vem primeiro. */
export function buyersFor(rows: SoldRow[]): (sku: string, name: string, max?: number) => Prospect[] {
  const by = new Map<string, Map<string, Prospect & { skus: Set<string>; items: Map<string, string> }>>();
  const list = withCustomerKeys(rows.map((r) => ({ key: "", name: id(r.cliente), phone: id(r.customer_phone), email: id(r.customer_email).toLowerCase(), r })));
  for (const x of list) {
    const f = familyOf(x.r.descricao); if (!f || MARKETPLACE.test(x.email) || (!x.phone && !x.email)) continue;
    const m = by.get(f) ?? by.set(f, new Map()).get(f)!, c = m.get(x.key) ?? { name: x.name, phone: "", email: "", bought: "", at: "", total: 0, skus: new Set<string>(), items: new Map<string, string>() };
    c.phone ||= x.phone; c.email ||= x.email; c.total += Number(x.r.valor_faturavel) || 0; c.skus.add(id(x.r.sku)); const n = id(x.r.descricao); if ((c.items.get(n) || "") < x.r.data_pedido) c.items.set(n, x.r.data_pedido); m.set(x.key, c);
  }
  return (sku, name, max = 15) => {
    const w = words(name), out: (Prospect & { s: number })[] = [];
    for (const c of by.get(familyOf(name))?.values() || []) {
      if (c.skus.has(id(sku))) continue;
      let best = { s: -1, n: "", at: "" }; for (const [n, at] of c.items) { const s = [...words(n)].filter((x) => w.has(x)).length; if (s > best.s || (s === best.s && at > best.at)) best = { s, n, at }; }
      out.push({ name: c.name, phone: c.phone, email: c.email, bought: best.n, at: best.at.slice(0, 10), total: c.total, s: best.s });
    }
    return out.sort((a, b) => b.s - a.s || b.total - a.total).slice(0, max).map(({ s: _s, ...p }) => p);
  };
}

export interface SearchSale { term: string; searches: number; found: number; sold: number; per100: number }
/**
 * Termos muito buscados que acham produto e quase não vendem. O contador da loja é acumulado: as buscas do período são a diferença
 * entre a primeira e a última leitura do termo.
 */
export function searchedNotSold(terms: StoreTerm[], rows: SoldRow[], from: string, min = 20): { list: SearchSale[]; usual: number | null; since: string } {
  const reads = new Map<string, StoreTerm[]>(); for (const t of terms) { const k = termKey(t.term); if (k && t.report_date && t.report_date >= from) (reads.get(k) ?? reads.set(k, []).get(k)!).push(t); }
  const sales = new Map<string, number>(); for (const r of rows) if (r.data_pedido.slice(0, 10) >= from) sales.set(id(r.descricao), (sales.get(id(r.descricao)) || 0) + (Number(r.quantidade) || 0));
  const names = [...sales].map(([n, q]) => ({ w: new Set(termKey(n).split(" ")), q })), all: SearchSale[] = []; let since = "";
  for (const [k, l] of reads) {
    // "Cadeira" e "cadeiras" têm contadores separados: soma a diferença de cada grafia.
    const by = new Map<string, StoreTerm[]>(); l.forEach((t) => { const n = t.term.trim().toLowerCase(); (by.get(n) ?? by.set(n, []).get(n)!).push(t); });
    let searches = 0, found = 0, name = "", top = 0;
    for (const v of by.values()) { v.sort((a, b) => a.report_date!.localeCompare(b.report_date!)); const a = v[0], b = v[v.length - 1], d = Math.max(0, (Number(b.uses_count) || 0) - (Number(a.uses_count) || 0)); searches += d; found = Math.max(found, Number(b.results_count) || 0); if (d >= top) { top = d; name = b.term; } if (!since || a.report_date! < since) since = a.report_date!; }
    if (searches < min || !found) continue;
    const ws = k.split(" "), sold = names.filter((n) => ws.every((x) => n.w.has(x))).reduce((s, n) => s + n.q, 0);
    all.push({ term: name, searches, found, sold, per100: (sold / searches) * 100 });
  }
  if (all.length < 5) return { list: all.filter((x) => !x.sold).sort((a, b) => b.searches - a.searches), usual: null, since };
  const sorted = all.map((x) => x.per100).sort((a, b) => a - b), usual = sorted[Math.floor(sorted.length / 2)];
  return { list: all.filter((x) => x.per100 < usual / 2 || !x.sold).sort((a, b) => b.searches - a.searches), usual, since };
}
