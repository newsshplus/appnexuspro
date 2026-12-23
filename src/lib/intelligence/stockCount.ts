/** Contagem de estoque: quais produtos contar hoje e quanto as diferenças valem. Não altera o estoque de lugar nenhum. */
const DAY = 86_400_000, num = (d: string) => Math.floor(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / DAY);
export interface StockItem { sku: string; name: string; image: string; qty: number; unit: number; /** Valor pelo custo; sem custo, pelo preço do site. */ byCost: boolean }
export interface Sold { sku: string; date: string; qty: number }
/** s = SKU, d = data e hora, q = no sistema, c = contado, u = valor da unidade, w = motivo, f = já ajustado no Magento. */
export interface Count { s: string; d: string; q: number; c: number; u: number; w?: string; f?: boolean }
export interface Asked { s: string; d: string; why: string }
export interface CountBook { log: Count[]; asked: Asked[] }
export const COUNT_KEY = "contagem_estoque", NO_COUNT: CountBook = { log: [], asked: [] }, KEEP = 3000;
export const CAUSES = ["Avaria", "Perda ou furto", "Venda sem lançar", "SKU trocado", "Erro na entrada", "Não sei"];
export interface Pick extends StockItem { why: string; score: number }
export const skuOf = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, "");

const br = (d: string) => d.slice(0, 10).split("-").reverse().join("/"), n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
/** Última contagem de cada produto. */
export const latest = (log: Count[]) => { const m = new Map<string, Count>(); for (const x of log) { const o = m.get(x.s); if (!o || o.d <= x.d) m.set(x.s, x); } return m; };

/** Os produtos com mais sinais de saldo errado primeiro; depois, os de maior valor que ninguém contou. */
export function pickToCount(items: StockItem[], sales: Sold[], book: CountBook, now: string): Pick[] {
  const by = new Map<string, Map<number, number>>(); let newest = 0;
  for (const s of sales) { const d = num(s.date), m = by.get(s.sku) ?? new Map<number, number>(); m.set(d, (m.get(d) || 0) + s.qty); by.set(s.sku, m); if (d > newest) newest = d; }
  // Se as vendas estão atrasadas, o silêncio conta só até a última venda carregada.
  const today = num(now), read = Math.min(today, newest || today), last = latest(book.log), asked = new Map(book.asked.map((a) => [a.s, a]));
  return items.flatMap((i): Pick[] => {
    const a = asked.get(i.sku), c = last.get(i.sku), value = Math.max(0, i.qty) * i.unit, plus = Math.log10(value + 1) * 5;
    if (a) return [{ ...i, why: a.why, score: 1000 + plus }];
    if (c && today - num(c.d) < (c.c === c.q ? 120 : 30)) return [];
    const days = [...(by.get(i.sku)?.keys() || [])].filter((d) => d <= read).sort((x, y) => x - y), end = days[days.length - 1];
    if (i.qty < 0) return [{ ...i, why: `O sistema mostra saldo negativo: ${n(i.qty)}.`, score: 120 + plus }];
    if (i.qty === 0) return end !== undefined && read - end <= 14 ? [{ ...i, why: `O sistema diz que acabou, mas vendeu em ${br(new Date(end * DAY).toISOString())}. Pode haver unidade sem lançar.`, score: 70 + i.unit / (i.unit + 100) * 10 }] : [];
    if (end !== undefined) {
      const near = days.filter((d) => d > end - 180), quiet = read - end;
      if (near.length >= 6) { const every = (end - near[0]) / (near.length - 1); if (quiet >= 7 && Math.exp(-quiet / Math.max(1, every)) < 0.02) return [{ ...i, why: `Vendia a cada ${n(Math.max(1, Math.round(every)))} ${Math.round(every) > 1 ? "dias" : "dia"} e não vende há ${n(quiet)}. Pode não estar na prateleira.`, score: 80 + plus }]; }
    }
    if (value <= 0) return [];
    if (end === undefined || read - end > 365) return [{ ...i, why: `${end === undefined ? "Sem venda registrada em 2 anos" : "Sem venda há mais de 1 ano"}. Confirme se ainda existe.`, score: 35 + plus }];
    return [{ ...i, why: c ? `Última contagem em ${br(c.d)}.` : "Nunca foi contado por aqui.", score: 10 + plus }];
  }).sort((x, y) => y.score - x.score || x.sku.localeCompare(y.sku));
}

/** Vendas de poucos dias atrás podem ainda estar na prateleira, esperando sair. */
export const justSold = (sales: Sold[], sku: string, now: string, days = 5) => sales.reduce((a, s) => a + (s.sku === sku && num(now) - num(s.date) >= 0 && num(now) - num(s.date) < days ? s.qty : 0), 0);
export function meaning(system: number, counted: number, recent: number): string {
  const d = counted - system; if (!d) return "Bateu.";
  return d < 0 ? `Faltam ${n(-d)}.` : `Sobram ${n(d)}.${recent > 0 && d <= recent ? ` Foram vendidas ${n(recent)} nos últimos 5 dias: podem ser pedidos que ainda não saíram.` : ""}`;
}
export function record(book: CountBook, c: Count): CountBook { return { log: [...(book.log || []), c].slice(-KEEP), asked: (book.asked || []).filter((a) => a.s !== c.s) }; }
/** Junta pedidos de contagem sem repetir produto. */
export function ask(book: CountBook, list: Asked[]): CountBook { const m = new Map((book.asked || []).map((a) => [a.s, a])); for (const a of list) m.set(a.s, a); return { log: book.log || [], asked: [...m.values()].slice(-300) }; }
export const markFixed = (book: CountBook, sku: string, d: string): CountBook => ({ ...book, log: book.log.map((x) => (x.s === sku && x.d === d ? { ...x, f: true } : x)) });

export interface Fix extends Count { /** Saldo que deveria estar no sistema agora: o contado menos o que vendeu depois. */ now: number }
export interface CountSummary { counted: number; right: number; lack: number; extra: number; fixes: Fix[]; causes: { name: string; value: number; items: number }[] }
/** Resultado dos últimos `days` dias, valendo a última contagem de cada produto. */
export function summary(book: CountBook, sales: Sold[], stock: Map<string, number>, now: string, days = 90): CountSummary {
  const all = [...latest(book.log).values()], l = all.filter((x) => num(now) - num(x.d) < days), causes = new Map<string, { value: number; items: number }>(); let lack = 0, extra = 0;
  for (const x of l) { const v = (x.c - x.q) * x.u; if (v < 0) { lack -= v; const k = x.w || "Não sei", g = causes.get(k) ?? { value: 0, items: 0 }; g.value -= v; g.items++; causes.set(k, g); } else extra += v; }
  const after = new Map<string, number>(); for (const s of sales) { const c = all.find((x) => x.s === s.sku && x.c !== x.q && !x.f); if (c && num(s.date) > num(c.d)) after.set(s.sku, (after.get(s.sku) || 0) + s.qty); }
  // Quando o saldo do sistema já é o certo, o ajuste foi feito por lá.
  const fixes = all.filter((x) => x.c !== x.q && !x.f).map((x) => ({ ...x, now: Math.max(0, x.c - (after.get(x.s) || 0)) })).filter((x) => stock.get(x.s) !== x.now).sort((a, b) => Math.abs((b.c - b.q) * b.u) - Math.abs((a.c - a.q) * a.u));
  return { counted: l.length, right: l.filter((x) => x.c === x.q).length, lack, extra, fixes, causes: [...causes].map(([name, g]) => ({ name, ...g })).sort((a, b) => b.value - a.value) };
}
