/** Mede o antes e o depois de uma mudança, descontando o que aconteceu com o resto da loja no mesmo período. */
export interface Event { date: string; value: number }
export interface Effect { days: number; until: string; before: number; after: number; expected: number; effect: number; ratio: number; low: number; high: number; corrected: "loja" | "ano" | null; events: number }
const DAY = 86_400_000, num = (s: string) => Math.floor(Date.parse(s.slice(0, 10)) / DAY), iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

function sums(rows: Event[], start: number, days: number) {
  const a: number[] = [], b: number[] = [];
  for (const r of rows) { const d = num(r.date); if (d >= start && d < start + days) a.push(r.value); else if (d >= start - days && d < start) b.push(r.value); }
  // Variância relativa de uma soma de compras: poucas compras ou valores muito desiguais aumentam a dúvida.
  const v = (x: number[]) => { const s = x.reduce((p, q) => p + q, 0); return s > 0 ? x.reduce((p, q) => p + q * q, 0) / (s * s) : 0; }, t = (x: number[]) => x.reduce((p, q) => p + q, 0);
  return { a: t(a), b: t(b), na: a.length, nb: b.length, noise: v(a) + v(b) };
}
/**
 * `rest` é o resto da loja no mesmo período; sem ele, usa a mesma época do ano anterior. O próprio dia da mudança já conta como depois.
 * A janela de antes tem o mesmo tamanho da de depois. A faixa cobre 90% dos casos.
 */
export function beforeAfter(target: Event[], rest: Event[] | null, start: string, days: number, last: string): Effect | null {
  const s = num(start), n = Math.min(days, num(last) - s + 1); if (!(n >= 1) || !target.length) return null;
  const oldest = target.concat(rest || []).reduce((a, r) => (r.date < a ? r.date : a), "9999"); if (num(oldest) > s - n) return null;
  const t = sums(target, s, n); if (!(t.b > 0)) return null;
  const year = () => (num(oldest) <= s - 364 - n ? sums(target, s - 364, n) : null), c = rest ? sums(rest, s, n) : year(), ok = !!c && c.na >= 20 && c.nb >= 20 && c.a > 0 && c.b > 0;
  const market = ok ? c!.a / c!.b : 1, expected = t.b * market, ratio = t.a / expected, se = Math.sqrt((t.a > 0 ? t.noise : t.noise + 1) + (ok ? c!.noise : 0)), k = Math.exp(1.645 * se);
  return { days: n, until: iso(s + n - 1), before: t.b, after: t.a, expected, effect: t.a - expected, ratio, low: ratio / k, high: t.a > 0 ? ratio * k : (3 / Math.max(1, t.nb)) / market, corrected: ok ? (rest ? "loja" : "ano") : null, events: t.na + t.nb };
}

export interface PriceTest { id: string; sku: string; name: string; from: number; to: number; cost: number | null; start: string; days: number; closed?: string }
export interface PriceResult { sales: Effect; soldAt: number | null; elasticity: number | null; profitBefore: number | null; profitNow: number | null; verdict: "vale" | "nao" | "cedo" | "sem_custo"; applied: boolean }
export interface Sold { sku: string | null; data_pedido: string; quantidade: number | null; valor_faturavel: number | null }
/** Resultado do teste de preço pelo lucro por dia, e não pela venda. Só afirma quando a faixa inteira aponta para o mesmo lado. */
export function priceResult(t: PriceTest, rows: Sold[], last: string): PriceResult | null {
  const mine: Event[] = [], rest: Event[] = []; let v = 0, q = 0;
  const end = iso(num(t.start) + t.days - 1);
  for (const r of rows) { const units = Number(r.quantidade) || 0; if (!(units > 0)) continue; const d = r.data_pedido.slice(0, 10); if (String(r.sku || "").trim() === t.sku) { mine.push({ date: d, value: units }); if (d >= t.start && d <= end) { v += Number(r.valor_faturavel) || 0; q += units; } } else rest.push({ date: d, value: units }); }
  const s = beforeAfter(mine, rest, t.start, t.days, last); if (!s) return null;
  const soldAt = q ? v / q : null, gain = t.to / t.from - 1, applied = soldAt == null || Math.abs(soldAt - t.to) <= Math.abs(soldAt - t.from), elasticity = s.after > 0 && Math.abs(gain) > 0.001 ? (s.ratio - 1) / gain : null;
  if (t.cost == null) return { sales: s, soldAt, elasticity, profitBefore: null, profitNow: null, verdict: "sem_custo", applied };
  const mb = t.from - t.cost, mn = t.to - t.cost, before = (s.expected * mb) / s.days, now = (s.after * mn) / s.days, at = (k: number) => k * mn, lo = Math.min(at(s.low), at(s.high)), hi = Math.max(at(s.low), at(s.high));
  const verdict = s.days < Math.min(14, t.days) || !applied ? "cedo" : lo > mb ? "vale" : hi < mb ? "nao" : "cedo";
  return { sales: s, soldAt, elasticity, profitBefore: before, profitNow: now, verdict, applied };
}

export interface Candidate { sku: string; name: string; perDay: number; price: number; days: number }
/** Produtos com venda suficiente para um teste dar resposta em até 60 dias (perto de 60 vendas em cada período). */
export function testCandidates(rows: (Sold & { descricao?: string | null })[], last: string, max = 12): Candidate[] {
  const m = new Map<string, { name: string; n: number; q: number; v: number }>(), from = iso(num(last) - 89);
  for (const r of rows) { const k = String(r.sku || "").trim(), q = Number(r.quantidade) || 0; if (!k || !(q > 0) || r.data_pedido.slice(0, 10) < from) continue; const g = m.get(k) ?? { name: "", n: 0, q: 0, v: 0 }; g.name ||= String(r.descricao || k); g.n++; g.q += q; g.v += Number(r.valor_faturavel) || 0; m.set(k, g); }
  return [...m].map(([sku, g]) => ({ sku, name: g.name || sku, perDay: g.q / 90, price: g.v / g.q, days: Math.max(14, Math.ceil(60 / (g.n / 90))) })).filter((c) => c.days <= 60 && c.price > 0).sort((a, b) => a.days - b.days || b.perDay * b.price - a.perDay * a.price).slice(0, max);
}

export type Scope = "loja" | "canal" | "vendedor" | "produto";
export interface Entry { id: string; title: string; why: string; date: string; scope: Scope; target: string; expected: number | null }
export function entryResult(e: Entry, days: number, sales: { date: string; value: number; channel?: string; seller?: string }[], items: Sold[], last: string): Effect | null {
  const all: (Event & { k: string })[] = e.scope === "produto" ? items.map((r) => ({ date: r.data_pedido.slice(0, 10), value: Number(r.valor_faturavel) || 0, k: String(r.sku || "").trim() })) : sales.map((r) => ({ date: r.date, value: r.value, k: (e.scope === "canal" ? r.channel : r.seller) || "" }));
  const good = all.filter((r) => r.value > 0); if (e.scope === "loja") return beforeAfter(good, null, e.date, days, last);
  return beforeAfter(good.filter((r) => r.k === e.target), good.filter((r) => r.k !== e.target), e.date, days, last);
}
