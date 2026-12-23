/** O resultado de cada pedido da China que já chegou: o que custou, o que vendeu e em quantos dias devolveu o dinheiro. Só leitura. */
const DAY = 86_400_000;
export const num = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);
export const iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

export interface BoxLine { order: string; ref: string; supplier: string; sku: string; name: string; arrived: string; qty: number; unitUsd: number | null; taxedUsd: number | null; /** Cotação do dólar paga neste pedido, quando a planilha traz. */ rate: number | null }
export interface BoxSale { sku: string; date: string; qty: number; value: number }
export interface Bought { sku: string; date: string; unit: number }
export type CostFrom = "registrado" | "com-imposto" | "fabrica";
export interface Cost { unit: number; from: CostFrom; /** De onde e de quando é o número usado. */ note: string }
export interface LineResult extends BoxLine { cost: Cost | null; sold: number; revenue: number; left: number; missing: number; ahead: number; first: string; last: string; lesson: Lesson; why: string; perMonth: number }
export type Lesson = "repetir" | "menos" | "nao" | "cedo" | "normal";
export type Verdict = "pago" | "caminho" | "lento" | "prejuizo" | "novo" | "sem-custo";
export interface BoxResult {
  order: string; ref: string; supplier: string; arrived: string; age: number; lines: LineResult[]; cost: number; revenue: number; profit: number; units: number; sold: number; missing: number; missingValue: number;
  /** Parte do custo que só tem o preço da fábrica, sem imposto. */ thin: number; noCost: number; paidOn: string | null; paidIn: number | null; eta: number | null; total: number; verdict: Verdict; usedToday: boolean;
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }), usd = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "USD" }), br = (d: string) => d.slice(0, 10).split("-").reverse().join("/"), n1 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
/** Cotação que faz sentido para o real. A coluna da planilha às vezes traz o valor pago, não a cotação. */
export const okRate = (v: number | null | undefined) => (v && v >= 3 && v <= 9 ? v : null);

/** Ordem: custo registrado em Compras perto da chegada, valor com imposto da planilha, preço de fábrica. */
export function costOf(l: BoxLine, bought: Bought[], fx: number | null): Cost | null {
  const near = bought.filter((b) => b.unit > 0 && b.date && Math.abs(num(b.date) - num(l.arrived)) <= 150).sort((a, b) => Math.abs(num(a.date) - num(l.arrived)) - Math.abs(num(b.date) - num(l.arrived)))[0];
  if (near) return { unit: near.unit, from: "registrado", note: `${brl(near.unit)} registrado em Compras em ${br(near.date)}` };
  const rate = l.rate ?? fx; if (!rate) return null; const at = l.rate ? `dólar pago no pedido, ${brl(l.rate)}` : `dólar de hoje, ${brl(rate)}`;
  if (l.taxedUsd) return { unit: l.taxedUsd * rate, from: "com-imposto", note: `${usd(l.taxedUsd)} com imposto na planilha, ${at}` };
  return l.unitUsd ? { unit: l.unitUsd * rate, from: "fabrica", note: `${usd(l.unitUsd)} só da fábrica, sem imposto nem frete, ${at}` } : null;
}

export interface ResultInput { lines: BoxLine[]; sales: BoxSale[]; /** Primeiro dia com vendas carregadas. */ since: string; stock: Map<string, number>; bought: Bought[]; fx: number | null; /** Preço à vista do site, para o que ainda não vendeu. */ price: Map<string, number>; /** Imposto e comissão sobre a venda, em %. */ off: number; today: string }
export interface Flow { sku: string; date: number; qty: number; value: number }

/**
 * Cada venda sai do lote mais antigo que ainda tem unidade. O que já estava no estoque antes do primeiro lote sai primeiro:
 * esse saldo é o estoque de hoje mais o que vendeu, menos o que chegou. Se a conta der negativa, faltam unidades e o sistema mostra.
 */
export function boxResults(p: ResultInput): BoxResult[] {
  const today = num(p.today), since = num(p.since), keep = 1 - Math.min(90, Math.max(0, p.off)) / 100, bySku = new Map<string, LineResult[]>(), pays = new Map<string, Map<number, number>>(), bought = new Map<string, Bought[]>(), sales = new Map<string, Flow[]>();
  for (const b of p.bought) bought.set(b.sku, [...(bought.get(b.sku) || []), b]);
  for (const s of p.sales) if (s.qty > 0) { const l = sales.get(s.sku) ?? []; l.push({ sku: s.sku, date: num(s.date), qty: s.qty, value: s.value * keep }); sales.set(s.sku, l); }
  for (const l of p.lines) {
    const a = num(l.arrived); if (!(l.qty > 0) || !Number.isFinite(a) || a < since || a > today) continue; // antes das vendas carregadas não há como medir
    const g = bySku.get(l.sku) ?? [], same = g.find((x) => x.order === l.order && x.unitUsd === l.unitUsd); if (same) { same.qty += l.qty; continue; }
    g.push({ ...l, cost: null, sold: 0, revenue: 0, left: 0, missing: 0, ahead: 0, first: "", last: "", lesson: "normal", why: "", perMonth: 0 }); bySku.set(l.sku, g);
  }
  for (const [sku, lots] of bySku) {
    lots.sort((a, b) => a.arrived.localeCompare(b.arrived)); const first = num(lots[0].arrived), sold = (sales.get(sku) || []).filter((s) => s.date >= first).sort((a, b) => a.date - b.date), stock = p.stock.get(sku), all = lots.reduce((a, l) => a + l.qty, 0);
    let old = stock === undefined ? 0 : Math.max(0, stock + sold.reduce((a, s) => a + s.qty, 0) - all); const start = old, room = new Map(lots.map((l) => [l, l.qty])); let i = 0, gone = 0;
    const enter = (d: number) => { for (; i < lots.length && num(lots[i].arrived) <= d; i++) lots[i].ahead = Math.max(0, start + lots.slice(0, i).reduce((a, l) => a + l.qty, 0) - gone); };
    for (const s of sold) {
      enter(s.date); let q = s.qty; gone += q; const each = s.value / s.qty, take = Math.min(old, q); old -= take; q -= take;
      for (const l of lots) { if (q <= 1e-9) break; if (num(l.arrived) > s.date) break; const t = Math.min(room.get(l)!, q); if (!(t > 0)) continue; room.set(l, room.get(l)! - t); q -= t; l.sold += t; l.revenue += t * each; l.first ||= iso(s.date); l.last = iso(s.date); const m = pays.get(l.order) ?? new Map<number, number>(); m.set(s.date, (m.get(s.date) || 0) + t * each); pays.set(l.order, m); }
    }
    enter(today); let lack = stock === undefined ? 0 : Math.max(0, [...room.values()].reduce((a, v) => a + v, 0) + old - stock);
    for (const l of lots) { const r = room.get(l)!, m = Math.min(r, lack); lack -= m; l.missing = m; l.left = r - m; l.cost = costOf(l, bought.get(sku) || [], p.fx); }
  }
  const boxes = new Map<string, LineResult[]>(); for (const l of [...bySku.values()].flat()) boxes.set(l.order, [...(boxes.get(l.order) || []), l]);
  return [...boxes].map(([order, lines]): BoxResult => {
    const arrived = lines.reduce((a, l) => (l.arrived < a ? l.arrived : a), lines[0].arrived), a = num(arrived), age = today - a, known = lines.filter((l) => l.cost), cost = known.reduce((s, l) => s + l.cost!.unit * l.qty, 0), whole = known.length === lines.length;
    // Sem o custo de uma linha, a venda dela também sai da conta: senão o contêiner pareceria pago antes da hora.
    const revenue = known.reduce((s, l) => s + l.revenue, 0), ratio = whole ? 1 : (() => { const t = lines.reduce((s, l) => s + l.revenue, 0); return t > 0 ? revenue / t : 0; })();
    let sum = 0, paid: number | null = null; for (const [d, v] of [...(pays.get(order) || new Map<number, number>())].sort((x, y) => x[0] - y[0])) { sum += v * ratio; if (cost > 0 && sum >= cost - 1e-6) { paid = d; break; } }
    let total = 0;
    for (const l of lines) {
      const days = Math.max(1, today - num(l.arrived)), price = l.sold > 0 ? l.revenue / l.sold : (p.price.get(l.sku) || 0) * keep; l.perMonth = paceOf(l, today);
      if (l.cost) total += l.revenue + l.left * price; Object.assign(l, lessonOf(l, days, price));
    }
    const recent = Math.min(90, Math.max(1, age)), pace = [...(pays.get(order) || new Map<number, number>())].reduce((s, [d, v]) => s + (d > today - recent ? v * ratio : 0), 0) / recent, need = cost - revenue, eta = paid === null && cost > 0 && total >= cost && pace > 0 ? Math.ceil(need / pace) : null;
    const verdict: Verdict = cost <= 0 ? "sem-custo" : paid !== null ? "pago" : age < 30 ? "novo" : total < cost ? "prejuizo" : eta !== null && eta <= 365 ? "caminho" : "lento";
    return { order, ref: lines[0].ref, supplier: lines[0].supplier, arrived, age, lines: lines.sort((x, y) => (y.cost?.unit || 0) * y.qty - (x.cost?.unit || 0) * x.qty), cost, revenue, profit: revenue - known.reduce((s, l) => s + l.cost!.unit * l.sold, 0), units: lines.reduce((s, l) => s + l.qty, 0), sold: lines.reduce((s, l) => s + l.sold, 0), missing: lines.reduce((s, l) => s + l.missing, 0), missingValue: known.reduce((s, l) => s + l.missing * l.cost!.unit, 0), thin: cost > 0 ? known.filter((l) => l.cost!.from === "fabrica").reduce((s, l) => s + l.cost!.unit * l.qty, 0) / cost : 0, noCost: lines.length - known.length, paidOn: paid === null ? null : iso(paid), paidIn: paid === null ? null : paid - a, eta, total, verdict, usedToday: known.some((l) => l.cost!.from !== "registrado" && !l.rate) };
  }).sort((x, y) => y.arrived.localeCompare(x.arrived));
}

/** Vendas por mês, contadas da primeira venda do lote: antes dela o estoque antigo estava na frente. */
const paceOf = (l: LineResult, today: number) => (l.first ? (l.sold / Math.max(30, (l.left > 0 ? today : num(l.last)) - num(l.first) + 1)) * 30.4 : 0);
/** O que a venda deste lote ensina para o próximo pedido. */
function lessonOf(l: LineResult, days: number, price: number): { lesson: Lesson; why: string } {
  const part = l.sold / l.qty, per = l.perMonth, unit = l.cost?.unit || 0;
  if (l.sold >= 3 && unit && price < unit) return { lesson: "nao", why: `vendeu a ${brl(price)} e custou ${brl(unit)}` };
  if (days < 60 && part < 0.9) return { lesson: "cedo", why: `chegou há ${days} dias` };
  if (part >= 0.9 && l.last) { const t = Math.max(1, num(l.last) - num(l.arrived)); return t <= 180 && unit ? { lesson: "repetir", why: `vendeu ${Math.round(part * 100)}% em ${t} dias` } : { lesson: "normal", why: `levou ${t} dias para acabar` }; }
  if (l.left <= 0) return { lesson: "normal", why: "o que falta não está mais no estoque" };
  if (l.sold <= 0) return l.ahead > 0 ? { lesson: "menos", why: `ainda há estoque mais antigo na frente (${n1(l.ahead)} un. quando chegou)` } : days >= 120 ? { lesson: "nao", why: `nenhuma venda em ${days} dias` } : { lesson: "cedo", why: `nenhuma venda em ${days} dias` };
  const months = l.left / per; if (part >= 0.5 && unit && l.qty / per <= 6) return { lesson: "repetir", why: `vendeu ${Math.round(part * 100)}%, cerca de ${n1(per)} por mês` };
  return months > 12 ? { lesson: "menos", why: `vende ${n1(per)} por mês: o que sobrou dura ${months > 36 ? "mais de 3 anos" : `${Math.round(months)} meses`}` } : { lesson: "normal", why: `vende ${n1(per)} por mês` };
}

// ---------- Previsão de retorno ----------
export interface PayLine { sku: string; qty: number; unit: number | null; ahead: number }
export interface PayBack { days: number | null; cost: number; /** Parte do custo em produtos sem venda anterior. */ unknown: number; total: number }
/** Ritmo e preço de cada produto nos 180 dias antes da data. Conta desde a primeira venda, para não punir produto novo. */
export function paceAt(sales: Map<string, Flow[]>, sku: string, at: number): { perDay: number; price: number } | null {
  const l = (sales.get(sku) || []).filter((s) => s.date < at && s.date >= at - 180); if (!l.length) return null;
  const q = l.reduce((a, s) => a + s.qty, 0), first = Math.min(...l.map((s) => s.date)); return { perDay: q / Math.max(30, at - first), price: l.reduce((a, s) => a + s.value, 0) / q };
}
export function payBack(lines: PayLine[], sales: Map<string, Flow[]>, at: number): PayBack {
  const cost = lines.reduce((a, l) => a + (l.unit || 0) * l.qty, 0), run = lines.flatMap((l) => { const p = l.unit ? paceAt(sales, l.sku, at) : null; return p ? [{ ...l, ...p }] : []; }), seen = run.reduce((a, l) => a + l.unit! * l.qty, 0), unknown = cost > 0 ? 1 - seen / cost : 1;
  const got = (d: number) => run.reduce((a, l) => a + Math.min(l.qty, Math.max(0, d * l.perDay - l.ahead)) * l.price, 0), total = run.reduce((a, l) => a + l.qty * l.price, 0);
  // Com muito produto novo não há base: melhor dizer que não sabe.
  if (!(cost > 0) || unknown > 0.4) return { days: null, cost, unknown, total };
  for (let d = 1; d <= 1095; d++) if (got(d) >= seen) return { days: d, cost, unknown, total };
  return { days: null, cost, unknown, total };
}
export const flowsOf = (sales: BoxSale[], off: number) => { const m = new Map<string, Flow[]>(), keep = 1 - Math.min(90, Math.max(0, off)) / 100; for (const s of sales) if (s.qty > 0) { const l = m.get(s.sku) ?? []; l.push({ sku: s.sku, date: num(s.date), qty: s.qty, value: s.value * keep }); m.set(s.sku, l); } return m; };

export interface Proof { tested: number; /** Erro típico em dias. */ miss: number | null; /** Já deviam ter se pago e não se pagaram. */ late: number; pairs: { ref: string; said: number; real: number }[] }
/** Refaz a previsão no dia da chegada de cada contêiner, só com as vendas de antes, e compara com o que aconteceu. */
export function proofOf(boxes: BoxResult[], sales: Map<string, Flow[]>, since: string): Proof {
  const pairs: Proof["pairs"] = []; let late = 0;
  for (const b of boxes) {
    const at = num(b.arrived); if (b.verdict === "sem-custo" || at - num(since) < 90) continue;
    const said = payBack(b.lines.map((l) => ({ sku: l.sku, qty: l.qty, unit: l.cost?.unit ?? null, ahead: l.ahead })), sales, at).days; if (said === null) continue;
    if (b.paidIn !== null) pairs.push({ ref: b.ref, said, real: b.paidIn }); else if (b.age > said) late++;
  }
  const e = pairs.map((x) => Math.abs(x.said - x.real)).sort((a, b) => a - b); return { tested: pairs.length + late, miss: e.length ? e[Math.floor(e.length / 2)] : null, late, pairs };
}

export interface Advice { sku: string; name: string; supplier: string; lesson: Lesson; why: string; ref: string; arrived: string; perMonth: number; lost: number }
/** Um conselho por produto, sempre pelo último lote que chegou. */
export function advices(boxes: BoxResult[]): Advice[] {
  const m = new Map<string, Advice>();
  for (const b of boxes) for (const l of b.lines) { const o = m.get(l.sku); if (o && o.arrived >= l.arrived) continue; m.set(l.sku, { sku: l.sku, name: l.name, supplier: l.supplier, lesson: l.lesson, why: l.why, ref: b.ref, arrived: l.arrived, perMonth: l.perMonth, lost: l.left * (l.cost?.unit || 0) }); }
  return [...m.values()].sort((a, b) => b.lost - a.lost || b.perMonth - a.perMonth);
}
