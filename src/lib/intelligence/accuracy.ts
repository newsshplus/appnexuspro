import { MARKETPLACE, buyersOf, dayOf, type Purchase } from "../../../supabase/functions/_shared/recovery";
import { companyForecast, monthKey, monthOutlook, monthTotals } from "./companyForecast";
import { demandForecast } from "./demand";
import type { DailySale } from "./forecast";
import { comingAt } from "./lot10";
import type { SeasonData } from "./seasonality";

/**
 * O sistema acertou? Refaz cada previsão em datas passadas, só com as vendas até aquele dia, e confere com o que aconteceu.
 * `simple` é o chute que qualquer pessoa faria (repetir o último mês fechado): previsão que perde dele não serve para decidir.
 */
export interface Trial { month: string; said: number; low: number; high: number; real: number; simple: number }
export type Verdict = "confie" | "margem" | "nao" | "pouco";
export interface Judged { trials: Trial[]; error: number; simpleError: number; inside: number; /** Soma prevista contra a soma real, em %. */ bias: number; side: "mais" | "menos" | null; verdict: Verdict; /** Menor e maior real dividido pelo previsto. */ ratio: [number, number] }
const shift = (k: string, n: number) => monthKey(Number(k.slice(0, 4)), Number(k.slice(5)) - 1 + n), avg = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
function sum(l: number[]) { return l.reduce((a, b) => a + b, 0); }
const at = (k: string, day: number) => new Date(Number(k.slice(0, 4)), Number(k.slice(5)) - 1, day, 12);

export function verdictOf(n: number, error: number, simple: number): Verdict { return n < 3 ? "pouco" : error > 35 || error > simple * 1.1 ? "nao" : error <= 15 ? "confie" : "margem"; }
export function judge(trials: Trial[]): Judged | null {
  const l = trials.filter((t) => t.real > 0 && t.said > 0); if (!l.length) return null;
  const error = avg(l.map((t) => Math.abs(t.said - t.real) / t.real)) * 100, simpleError = avg(l.map((t) => Math.abs(t.simple - t.real) / t.real)) * 100, bias = (sum(l.map((t) => t.said)) / sum(l.map((t) => t.real)) - 1) * 100, over = l.filter((t) => t.said > t.real).length, ratios = l.map((t) => t.real / t.said);
  // Só fala em mania de errar para um lado quando quase todos os meses erraram para o mesmo lado.
  const side = l.length >= 4 && Math.abs(bias) >= 5 && Math.max(over, l.length - over) / l.length >= 0.75 && (over * 2 > l.length) === bias > 0 ? (bias > 0 ? "mais" : "menos") : null;
  return { trials: l, error, simpleError, inside: l.filter((t) => t.real >= t.low && t.real <= t.high).length, bias, side, verdict: verdictOf(l.length, error, simpleError), ratio: [Math.min(...ratios), Math.max(...ratios)] };
}

/** Primeiro mês inteiro do histórico: começo pela metade não serve de comparação. */
function whole(sales: DailySale[]): string { const s = sales.reduce((a, x) => (x.value > 0 && x.date < a ? x.date : a), "9999-12-31"); return Number(s.slice(8, 10)) <= 3 ? s.slice(0, 7) : shift(s.slice(0, 7), 1); }
/** Fechamento do mês, previsto no dia `day` de cada um dos últimos 12 meses. */
export function closingTrials(sales: DailySale[], day: number, now = new Date()): Trial[] {
  const cur = monthKey(now.getFullYear(), now.getMonth()), t = monthTotals(sales), first = whole(sales), out: Trial[] = [];
  for (let n = 12; n >= 1; n--) { const k = shift(cur, -n), before = shift(k, -1); if (before < first) continue; const when = at(k, day), end = `${k}-${String(day).padStart(2, "0")}`, o = monthOutlook(sales.filter((s) => s.date <= end), when); if (o) out.push({ month: k, said: o.value, low: o.low, high: o.high, real: t.get(k) || 0, simple: t.get(before) || 0 }); }
  return out;
}
/** Mês seguinte inteiro, previsto no meio do mês anterior. */
export function nextMonthTrials(sales: DailySale[], now = new Date()): Trial[] {
  const cur = monthKey(now.getFullYear(), now.getMonth()), t = monthTotals(sales), first = whole(sales), out: Trial[] = [];
  for (let n = 12; n >= 1; n--) { const k = shift(cur, -n), when = shift(k, -1), last = shift(k, -2); if (last < first) continue; const f = companyForecast(sales.filter((s) => s.date <= `${when}-15`), at(when, 15), 1)?.months[0]; if (f) out.push({ month: k, said: f.value, low: f.low, high: f.high, real: t.get(k) || 0, simple: t.get(last) || 0 }); }
  return out;
}

export interface Miss { sku: string; name: string; said: number; real: number }
export interface ProductTrials { months: { month: string; error: number; simpleError: number; said: number; real: number }[]; error: number; simpleError: number; verdict: Verdict; /** Vendeu bem mais que o previsto: risco de faltar. */ under: Miss[]; over: Miss[] }
/** Unidades por produto em cada um dos últimos 6 meses fechados. O erro soma a diferença de cada produto. */
export function productTrials(data: SeasonData, now = new Date()): ProductTrials | null {
  const cur = monthKey(now.getFullYear(), now.getMonth()), months: ProductTrials["months"] = [], by = new Map<string, Miss>(), keys = Object.keys(data.geral).filter((k) => Number(data.geral[k]) > 0).sort(), cut = (m: Record<string, number>, k: string) => Object.fromEntries(Object.entries(m).filter(([x]) => x < k));
  for (let n = 6; n >= 1; n--) {
    const k = shift(cur, -n), before = shift(k, -1); if (!keys.length || before < keys[0]) continue;
    const f = demandForecast({ geral: cut(data.geral, k), produtos: data.produtos.map((p) => ({ ...p, meses: cut(p.meses, k) })) }, at(k, 1), 1); if (!f) continue;
    const size = new Date(Number(k.slice(0, 4)), Number(k.slice(5)), 0).getDate(), units = new Map(f.products.map((p) => [p.sku, p.daily[0] * size])); let miss = 0, plain = 0, said = 0, real = 0;
    for (const p of data.produtos) { const sku = String(p.sku).trim(), g = units.get(sku) || 0, x = Number(p.meses[k]) || 0; miss += Math.abs(g - x); plain += Math.abs((Number(p.meses[before]) || 0) - x); said += g; real += x; if (n <= 3 && (g || x)) { const m = by.get(sku) ?? { sku, name: p.nome || sku, said: 0, real: 0 }; m.said += g; m.real += x; by.set(sku, m); } }
    if (real > 0) months.push({ month: k, error: (miss / real) * 100, simpleError: (plain / real) * 100, said, real });
  }
  if (!months.length) return null; const error = avg(months.map((m) => m.error)), simpleError = avg(months.map((m) => m.simpleError)), all = [...by.values()], gap = (m: Miss) => Math.abs(m.real - m.said);
  const far = (l: Miss[]) => l.filter((m) => gap(m) >= 5 && gap(m) >= Math.max(m.said, m.real) * 0.4).sort((a, b) => gap(b) - gap(a)).slice(0, 8);
  // Produto a produto o erro é sempre maior que no total da loja; aqui o corte é 60%, não 35%.
  return { months, error, simpleError, verdict: months.length < 3 ? "pouco" : error > 60 || error > simpleError * 1.1 ? "nao" : error <= 30 ? "confie" : "margem", under: far(all.filter((m) => m.real > m.said)), over: far(all.filter((m) => m.said > m.real)) };
}

export interface ClientTrials { pointed: number; hits: number; rate: number; common: number; said: number; real: number; verdict: Verdict; times: number }
/** Próximas 4 semanas: dos clientes apontados, quantos compraram, contra os outros clientes com 3 compras ou mais. */
export function clientTrials(rows: Purchase[], now = new Date()): ClientTrials | null {
  const today = dayOf(now.toISOString()), buyers = [...buyersOf(rows).values()].filter((b) => !MARKETPLACE.test(b.email)); let pointed = 0, hits = 0, rest = 0, restHits = 0, said = 0, real = 0, times = 0;
  for (const back of [28, 56, 84, 112, 140, 168]) {
    const d = today - back, list = new Map(comingAt(buyers as any, d).map((c) => [c.person.key, c])); if (list.size) times++;
    for (const b of buyers) { if (b.days.filter((x) => x <= d).length < 3) continue; const spent = b.days.reduce((a, x, i) => (x > d && x <= d + 28 ? a + b.values[i] : a), 0), did = b.days.some((x) => x > d && x <= d + 28), c = list.get(b.key); if (c) { pointed++; said += c.value; real += spent; if (did) hits++; } else { rest++; if (did) restHits++; } }
  }
  if (pointed < 20 || rest < 20) return null; const rate = hits / pointed, common = restHits / rest, all = (hits + restHits) / (pointed + rest), z = (rate - common) / Math.sqrt(all * (1 - all) * (1 / pointed + 1 / rest) || 1);
  return { pointed, hits, rate: rate * 100, common: common * 100, said, real, times, verdict: z < 1.96 ? "nao" : rate >= 0.5 ? "confie" : "margem" };
}
