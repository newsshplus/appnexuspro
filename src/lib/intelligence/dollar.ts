import type { MarginRow } from "./margin";

/** Efeito do dólar no custo dos importados. O custo em reais acompanha o dólar na parte importada; o preço fica igual. */
export interface DollarRow { sku: string; name: string; units: number; price: number; cost: number; newCost: number; pctNow: number; pctThen: number; keepPrice: number | null; impact: number }
export interface DollarView { list: DollarRow[]; impact: number; revenue: number; loss: number; notImported: number }
export const skuKey = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "").replace(/^0+/, "");
/** share: parte do custo que segue o dólar (mercadoria, frete e imposto de importação). O resto é gasto em reais. */
export function dollarEffect(rows: MarginRow[], imported: Set<string>, from: number, to: number, share = 1): DollarView | null {
  if (!(from > 0) || !(to > 0)) return null;
  const list: DollarRow[] = []; let notImported = 0;
  for (const r of rows) {
    if (!(r.unidades > 0) || !(r.receita > 0) || !(r.custo > 0)) continue;
    if (!imported.has(skuKey(r.sku))) { notImported++; continue; }
    const price = r.receita / r.unidades, cost = r.custo / r.unidades, newCost = cost * (1 + share * (to / from - 1)), now = 1 - cost / price;
    list.push({ sku: r.sku, name: r.nome || r.sku, units: r.unidades, price, cost, newCost, pctNow: now * 100, pctThen: (1 - newCost / price) * 100, keepPrice: now > 0 && now < 1 ? newCost / (1 - now) : null, impact: (cost - newCost) * r.unidades });
  }
  list.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  return { list, impact: list.reduce((a, r) => a + r.impact, 0), revenue: list.reduce((a, r) => a + r.price * r.units, 0), loss: list.filter((r) => r.pctThen < 0).length, notImported };
}
/** Dólar médio pago nas últimas compras, ponderado pelo valor. */
export function paidDollar(rows: { pag30Valor: number | null; pag30Dolar: number | null; pag70Valor: number | null; pag70Dolar: number | null }[]): number | null {
  let usd = 0, brl = 0; for (const r of rows) for (const [v, d] of [[r.pag30Valor, r.pag30Dolar], [r.pag70Valor, r.pag70Dolar]]) if (v && d && v > 0 && d > 2 && d < 15) { usd += v; brl += v * d; }
  return usd ? brl / usd : null;
}
