import type { DailySale } from "./forecast";

/** Previsão do faturamento dos próximos meses da empresa. Só leitura das vendas oficiais; não usa nem altera metas. */
export interface MonthForecast { month: string; value: number; low: number; high: number }
export interface CompanyForecast { months: MonthForecast[]; method: "ano_anterior" | "media"; growthPct: number | null; errorPct: number | null; tested: number }

export const monthKey = (y: number, m0: number) => new Date(Date.UTC(y, m0, 1)).toISOString().slice(0, 7);
const shift = (k: string, n: number) => monthKey(Number(k.slice(0, 4)), Number(k.slice(5)) - 1 + n);
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function monthTotals(sales: DailySale[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sales) { const k = s.date.slice(0, 7); m.set(k, (m.get(k) || 0) + s.value); }
  return m;
}

/** Mesmo mês do ano anterior, corrigido pelo ritmo dos 3 meses anteriores a `ref` contra os mesmos 3 do ano passado. */
function yearOverYear(t: Map<string, number>, target: string, ref: string, first: string) {
  const last3 = [1, 2, 3].map((n) => shift(ref, -n));
  const base = shift(target, -12);
  if (base < first || shift(last3[2], -12) < first) return null;
  const now = last3.reduce((a, k) => a + (t.get(k) || 0), 0), before = last3.reduce((a, k) => a + (t.get(shift(k, -12)) || 0), 0);
  const b = t.get(base) || 0;
  if (now <= 0 || before <= 0 || b <= 0) return null;
  const growth = Math.min(2, Math.max(0.5, now / before));
  return { value: b * growth, growth };
}

export function companyForecast(sales: DailySale[], now = new Date(), horizon = 3): CompanyForecast | null {
  const t = monthTotals(sales);
  const current = monthKey(now.getFullYear(), now.getMonth());
  const keys = [...t.keys()].filter((k) => (t.get(k) || 0) > 0).sort();
  if (!keys.length) return null;
  // O 1º mês do histórico pode estar pela metade: só vale a partir do seguinte, a não ser que comece no dia 1 a 3.
  const start = sales.reduce((a, s) => (s.value > 0 && s.date < a ? s.date : a), "9999-12-31");
  const first = Number(start.slice(8, 10)) <= 3 ? keys[0] : shift(keys[0], 1);
  const targets = Array.from({ length: horizon }, (_, i) => shift(current, i + 1));

  // Teste honesto: aplica a mesma conta aos meses já fechados e mede o erro médio.
  const errors: number[] = [];
  for (let n = 1; n <= 6; n++) {
    const k = shift(current, -n), real = t.get(k) || 0, p = yearOverYear(t, k, k, first);
    if (p && real > 0) errors.push(Math.abs(p.value - real) / real);
  }
  const preds = targets.map((k) => yearOverYear(t, k, current, first));
  if (preds.every(Boolean)) {
    const err = errors.length ? avg(errors) : null, band = Math.max(0.1, err ?? 0.25);
    return {
      method: "ano_anterior", growthPct: (preds[0]!.growth - 1) * 100, errorPct: err == null ? null : err * 100, tested: errors.length,
      months: targets.map((k, i) => ({ month: k, value: preds[i]!.value, low: preds[i]!.value * Math.max(0, 1 - band), high: preds[i]!.value * (1 + band) })),
    };
  }
  const last3 = [1, 2, 3].map((n) => shift(current, -n)).filter((k) => k >= first).map((k) => t.get(k) || 0);
  if (last3.length < 3) return null;
  const v = avg(last3);
  return { method: "media", growthPct: null, errorPct: null, tested: 0, months: targets.map((k) => ({ month: k, value: v, low: Math.min(...last3), high: Math.max(...last3) })) };
}

export interface ChannelMove { canal: string; now: number; before: number; diff: number; pct: number | null }
export function channelMoves(now: { canal: string; faturado: number }[], before: { canal: string; faturado: number }[]): ChannelMove[] {
  const m = new Map<string, ChannelMove>();
  const get = (c: string) => { if (!m.has(c)) m.set(c, { canal: c, now: 0, before: 0, diff: 0, pct: null }); return m.get(c)!; };
  now.forEach((x) => { get(x.canal).now += Number(x.faturado) || 0; });
  before.forEach((x) => { get(x.canal).before += Number(x.faturado) || 0; });
  return [...m.values()].map((x) => ({ ...x, diff: x.now - x.before, pct: x.before > 0 ? ((x.now - x.before) / x.before) * 100 : null })).sort((a, b) => a.diff - b.diff);
}
