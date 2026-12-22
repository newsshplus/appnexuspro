import { businessDays, forecastMonth, type DailySale } from "./forecast";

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

export interface MonthOutlook { value: number; low: number; high: number; errorPct: number | null; tested: number; method: "ritmo" | "ano_anterior" }
/**
 * Fechamento do mês atual. Repete a conta no mesmo dia útil dos últimos 6 meses fechados, por dois caminhos (ritmo do mês e
 * mesmo mês do ano passado), fica com o que errou menos e usa esse erro como faixa.
 */
export function monthOutlook(sales: DailySale[], now = new Date()): MonthOutlook | null {
  const y = now.getFullYear(), m0 = now.getMonth(), t = monthTotals(sales), iso = `${monthKey(y, m0)}-${String(now.getDate()).padStart(2, "0")}`;
  const elapsed = businessDays(y, m0 + 1).filter((d) => d <= iso).length, cur = monthKey(y, m0), realized = t.get(cur) || 0;
  const start = sales.reduce((a, s) => (s.value > 0 && s.date < a ? s.date : a), "9999-12-31");
  if (start > "9999") return null;
  const first = Number(start.slice(8, 10)) <= 3 ? start.slice(0, 7) : shift(start.slice(0, 7), 1);
  const pace = (k: string, n: number): number | null => {
    const [yy, mm] = k.split("-").map(Number), biz = businessDays(yy, mm);
    if (n < 1) return null;
    const day = biz[Math.min(n, biz.length) - 1];
    return forecastMonth({ year: yy, month: mm, today: new Date(`${day}T12:00:00`), goal: 0, sales: sales.filter((s) => s.date.startsWith(k) && s.date <= day) }).projected;
  };
  const err = { ritmo: [] as number[], ano_anterior: [] as number[] };
  for (let n = 1; n <= 6; n++) {
    const k = shift(cur, -n), real = t.get(k) || 0; if (k < first || real <= 0) continue;
    const a = pace(k, elapsed), b = yearOverYear(t, k, k, first);
    if (a !== null) err.ritmo.push(Math.abs(a - real) / real);
    if (b) err.ano_anterior.push(Math.abs(b.value - real) / real);
  }
  const now1 = pace(cur, elapsed), now2 = yearOverYear(t, cur, cur, first)?.value ?? null;
  const useYear = now2 !== null && now2 > realized && (now1 === null || (err.ano_anterior.length >= 3 && err.ritmo.length >= 3 && avg(err.ano_anterior) < avg(err.ritmo)));
  const value = useYear ? now2! : now1, e = useYear ? err.ano_anterior : err.ritmo;
  if (value === null) return null;
  const error = e.length ? avg(e) : null, band = error ?? 0.25;
  return { value, low: Math.max(realized, value * Math.max(0, 1 - band)), high: value * (1 + band), errorPct: error === null ? null : error * 100, tested: e.length, method: useYear ? "ano_anterior" : "ritmo" };
}

export interface ChannelMove { canal: string; now: number; before: number; diff: number; pct: number | null }
export function channelMoves(now: { canal: string; faturado: number }[], before: { canal: string; faturado: number }[]): ChannelMove[] {
  const m = new Map<string, ChannelMove>();
  const get = (c: string) => { if (!m.has(c)) m.set(c, { canal: c, now: 0, before: 0, diff: 0, pct: null }); return m.get(c)!; };
  now.forEach((x) => { get(x.canal).now += Number(x.faturado) || 0; });
  before.forEach((x) => { get(x.canal).before += Number(x.faturado) || 0; });
  return [...m.values()].map((x) => ({ ...x, diff: x.now - x.before, pct: x.before > 0 ? ((x.now - x.before) / x.before) * 100 : null })).sort((a, b) => a.diff - b.diff);
}
