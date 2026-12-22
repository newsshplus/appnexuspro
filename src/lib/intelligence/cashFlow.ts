import { businessDays, type DailySale } from "./forecast";
import { companyForecast, monthKey, monthOutlook } from "./companyForecast";
import { payGroup } from "./realProfit";

/** Caixa dos próximos 90 dias. Só leitura: junta a previsão de vendas, os pagamentos da China e as contas informadas. */
const DAY = 86_400_000, iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10), num = (s: string) => Math.floor(Date.parse(s.slice(0, 10)) / DAY);
export interface Bill { id: string; name: string; value: number; date: string; monthly: boolean }
export interface CashConfig { balance: number | null; balanceAt: string; fx: number | null; delays: Record<string, number>; bills: Bill[] }
export const NO_CASH: CashConfig = { balance: null, balanceAt: "", fx: null, delays: {}, bills: [] };
export const DELAYS: Record<string, number> = { Pix: 1, Boleto: 3, Cartão: 30, Outros: 7 };
export const delayOf = (c: CashConfig, group: string) => c.delays[group] ?? DELAYS[group] ?? 14;

export interface Mix { group: string; share: number }
export function payMix(sales: { data_pedido: string; canal?: string | null; categoria?: string | null; forma_pagto?: string | null; status_class?: string | null; valor_sem_frete?: number | null }[], from: string): Mix[] {
  const m = new Map<string, number>(); let all = 0;
  for (const s of sales) { const v = Number(s.valor_sem_frete) || 0; if (s.status_class !== "faturada" || s.data_pedido.slice(0, 10) < from || !(v > 0)) continue; const g = payGroup(`${s.canal || ""} ${s.categoria || ""}`, s.forma_pagto); m.set(g, (m.get(g) || 0) + v); all += v; }
  return [...m].map(([group, v]) => ({ group, share: v / all })).sort((a, b) => b.share - a.share);
}

export interface ChinaRow { numero: string; fornecedor: string; status: string; estadoPedido: string; valorTotalUsd: number | null; pag30Status: string; pag30Valor: number | null; pag70Status: string; pag70Valor: number | null; freteUsd: number | null; embarqueChina: string; previsaoNavio: string; chegadaGalpao: string }
export interface Due { name: string; usd: number; date: string | null }
const brDate = (s: string) => { const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
/** O que falta pagar das compras que ainda não chegaram. Data passada no pagamento quer dizer pago; data futura é o vencimento. */
export function chinaDue(rows: ChinaRow[], today: string): Due[] {
  const out: Due[] = [], open = /a pagar|pend|aguard|n[aã]o/i;
  for (const r of rows) {
    if (r.chegadaGalpao || /cancel/i.test(`${r.status} ${r.estadoPedido}`)) continue;
    const who = `${r.fornecedor} (compra ${r.numero})`, ship = brDate(r.embarqueChina), future = (d: string | null) => (d && d >= today ? d : null);
    const d30 = brDate(r.pag30Status), d70 = brDate(r.pag70Status), v30 = r.pag30Valor || 0, v70 = r.pag70Valor || Math.max(0, (r.valorTotalUsd || 0) - v30);
    if (v30 > 0 && (d30 ? d30 >= today : open.test(r.pag30Status))) out.push({ name: `Entrada: ${who}`, usd: v30, date: d30 });
    // Sem valor de saldo e sem status não há como saber se falta pagar: só conta quando a entrada existe.
    if (v70 > 0 && (d70 ? d70 >= today : open.test(r.pag70Status) || (!r.pag70Status && v30 > 0))) out.push({ name: `Saldo: ${who}`, usd: v70, date: d70 ?? future(ship) });
    const boat = future(brDate(r.previsaoNavio)); if ((r.freteUsd || 0) > 0 && boat) out.push({ name: `Frete: ${who}`, usd: r.freteUsd!, date: boat });
  }
  return out;
}

export interface CashInput { daily: DailySale[]; mix: Mix[]; config: CashConfig; tax: number | null; fees: Record<string, { pct: number | null; fixed: number | null }>; china: Due[]; now?: Date }
export interface Week { from: string; to: string; in: number; out: number; end: number; endLow: number }
export interface CashView { weeks: Week[]; low: { date: string; value: number }; prudent: { date: string; value: number }; negative: string | null; totalIn: number; totalOut: number; undated: number; big: { date: string; name: string; value: number }[] }
const DAYS = 91;
export function cashFlow({ daily, mix, config, tax, fees, china, now = new Date() }: CashInput): CashView | null {
  const month = monthOutlook(daily, now), next = companyForecast(daily, now, 4); if (!month || !next || !mix.length) return null;
  const y = now.getFullYear(), m0 = now.getMonth(), today = `${monthKey(y, m0)}-${String(now.getDate()).padStart(2, "0")}`, t0 = num(today);
  const sold = new Map<number, number>(), lowSold = new Map<number, number>();
  for (const s of daily) if (s.date < today) { const d = num(s.date); sold.set(d, (sold.get(d) || 0) + s.value); lowSold.set(d, sold.get(d)!); }
  const done = daily.filter((s) => s.date.startsWith(today.slice(0, 7)) && s.date < today).reduce((a, s) => a + s.value, 0);
  const spread = (k: string, value: number, low: number) => { const days = businessDays(Number(k.slice(0, 4)), Number(k.slice(5))).filter((d) => d >= today); for (const d of days) { sold.set(num(d), Math.max(0, value) / days.length); lowSold.set(num(d), Math.max(0, low) / days.length); } };
  spread(today.slice(0, 7), month.value - done, month.low - done); next.months.forEach((m) => spread(m.month, m.value, m.low));
  const inAt = (d: number, src: Map<number, number>) => mix.reduce((a, g) => a + (src.get(d - delayOf(config, g.group)) || 0) * g.share * (1 - (fees[g.group]?.pct || 0) / 100), 0);
  const outs: { d: number; name: string; value: number; low?: number }[] = [];
  let undated = 0; for (const c of china) { const v = c.usd * (config.fx || 0); if (!c.date) undated += v; outs.push({ d: c.date ? num(c.date) : t0 + 7, name: c.name, value: v }); }
  for (let i = 0; i <= 4; i++) {
    const k = monthKey(y, m0 + i), last = new Date(Date.UTC(y, m0 + i + 1, 0)).getUTCDate();
    for (const b of config.bills) if (b.monthly ? k >= b.date.slice(0, 7) : k === b.date.slice(0, 7)) outs.push({ d: num(`${k}-${String(Math.min(Number(b.date.slice(8, 10)), last)).padStart(2, "0")}`), name: b.name, value: b.value });
    if (tax) { const p = monthKey(y, m0 + i - 1), of = (src: Map<number, number>) => [...src].reduce((a, [d, v]) => a + (iso(d).startsWith(p) ? v : 0), 0) * tax / 100; outs.push({ d: num(`${k}-20`), name: "Imposto das vendas do mês anterior", value: of(sold), low: of(lowSold) }); }
  }
  const mine = outs.filter((o) => o.d >= t0 && o.d < t0 + DAYS && o.value > 0), weeks: Week[] = []; let cash = config.balance || 0, low = cash, min = { date: today, value: cash }, prudent = { date: today, value: cash }, negative: string | null = cash < 0 ? today : null, totalIn = 0, totalOut = 0;
  for (let w = 0; w < DAYS / 7; w++) {
    const wk: Week = { from: iso(t0 + w * 7), to: iso(t0 + w * 7 + 6), in: 0, out: 0, end: 0, endLow: 0 };
    for (let d = t0 + w * 7; d < t0 + w * 7 + 7; d++) {
      const a = inAt(d, sold), l = inAt(d, lowSold), o = mine.filter((x) => x.d === d), out = o.reduce((s, x) => s + x.value, 0);
      wk.in += a; wk.out += out; cash += a - out; low += l - o.reduce((s, x) => s + (x.low ?? x.value), 0);
      if (cash < min.value) min = { date: iso(d), value: cash }; if (low < prudent.value) prudent = { date: iso(d), value: low }; if (cash < 0 && !negative) negative = iso(d);
    }
    wk.end = cash; wk.endLow = low; totalIn += wk.in; totalOut += wk.out; weeks.push(wk);
  }
  return { weeks, low: min, prudent, negative, totalIn, totalOut, undated, big: mine.map((o) => ({ date: iso(o.d), name: o.name, value: o.value })).sort((a, b) => b.value - a.value).slice(0, 8) };
}
