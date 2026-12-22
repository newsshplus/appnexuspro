import type { SeasonData } from "./seasonality";
import { familyOf } from "./crossSell";
import { monthKey } from "./companyForecast";

/** Previsão de unidades por produto. A conta é escolhida pelo menor erro nos últimos 3 meses fechados. */
export interface SkuForecast { sku: string; name: string; family: string; daily: number[]; d30: number; d60: number; d90: number; last90: number }
export interface DemandForecast { products: SkuForecast[]; method: "recente" | "ano_anterior"; errorPct: number | null; totalErrorPct: number | null; months: number }
type Months = Record<string, number>;
const shift = (k: string, n: number) => monthKey(Number(k.slice(0, 4)), Number(k.slice(5)) - 1 + n);
const q = (m: Months, k: string) => Number(m[k]) || 0;

/** Previsão do mês `target` sabendo só o que aconteceu antes do mês `ref`. */
function guess(m: Months, target: string, ref: string, first: string, yearly: boolean): number {
  const last = [1, 2, 3].map((n) => shift(ref, -n)).filter((k) => k >= first), recent = last.length ? last.reduce((a, k) => a + q(m, k), 0) / last.length : 0;
  if (!yearly || shift(ref, -15) < first) return recent;
  const old = last.reduce((a, k) => a + q(m, shift(k, -12)), 0), base = q(m, shift(target, -12));
  // Produto sem vendas no ano passado não tem sazonalidade para copiar.
  return old >= 3 && base > 0 ? base * Math.min(2, Math.max(0.5, (recent * last.length) / old)) : recent;
}
export function demandForecast(data: SeasonData, now = new Date(), horizon = 90): DemandForecast | null {
  const cur = monthKey(now.getFullYear(), now.getMonth()), keys = Object.keys(data.geral).filter((k) => Number(data.geral[k]) > 0).sort(), first = keys[0];
  if (!first || shift(cur, -3) < first) return null;
  const tests = [1, 2, 3].map((n) => shift(cur, -n)).filter((k) => shift(k, -3) >= first);
  const test = (yearly: boolean) => {
    if (!tests.length || (yearly && shift(tests[tests.length - 1], -15) < first)) return null;
    let miss = 0, real = 0, total = 0;
    for (const k of tests) { let e = 0, r = 0; for (const p of data.produtos) { const g = guess(p.meses, k, k, first, yearly), x = q(p.meses, k); miss += Math.abs(g - x); e += g; r += x; } real += r; total += Math.abs(e - r); }
    return real > 0 ? { sku: (miss / real) * 100, total: (total / real) * 100 } : null;
  };
  const a = test(false), b = test(true), yearly = !!b && (!a || b.sku < a.sku), won = yearly ? b : a;
  const dates = Array.from({ length: horizon }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 + i)), size = (k: string) => new Date(Number(k.slice(0, 4)), Number(k.slice(5)), 0).getDate();
  const months = dates.map((d) => monthKey(d.getFullYear(), d.getMonth())), last = [1, 2, 3].map((n) => shift(cur, -n));
  const products = data.produtos.map((p): SkuForecast => {
    const per = new Map([...new Set(months)].map((k) => [k, guess(p.meses, k, cur, first, yearly) / size(k)])), daily = months.map((k) => per.get(k)!), sum = (n: number) => daily.slice(0, n).reduce((x, y) => x + y, 0);
    return { sku: String(p.sku).trim(), name: p.nome || p.sku, family: familyOf(p.nome), daily, d30: sum(30), d60: sum(60), d90: sum(90), last90: last.reduce((x, k) => x + q(p.meses, k), 0) };
  }).filter((p) => p.d90 > 0).sort((x, y) => y.d90 - x.d90);
  return { products, method: yearly ? "ano_anterior" : "recente", errorPct: won?.sku ?? null, totalErrorPct: won?.total ?? null, months: tests.length };
}
/** Em quantos dias o estoque acaba, pela previsão dia a dia. null = dura mais que os 90 dias previstos. */
export function runsOut(stock: number, daily: number[]): number | null {
  let left = stock;
  for (let i = 0; i < daily.length; i++) { left -= daily[i]; if (left < 0) return i; }
  return null;
}
