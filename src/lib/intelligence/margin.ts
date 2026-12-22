/** Margem bruta por produto (fn_margem_produto). Só entra produto com custo real; nada é estimado. */
export interface MarginRow { sku: string; nome: string | null; unidades: number; receita: number; custo: number; fonte: string }
export interface MarginData { receita_total: number; receita_com_custo: number; produtos_sem_custo: { sku: string; nome: string | null; receita: number }[]; produtos: MarginRow[] }
export interface MarginView extends MarginRow { lucro: number; pct: number; flag: "prejuizo" | "baixa" | null }

export function marginRows(d: MarginData, lowPct = 15): MarginView[] {
  return d.produtos.filter((p) => p.receita > 0 && p.custo > 0).map((p) => {
    const lucro = p.receita - p.custo, pct = (lucro / p.receita) * 100;
    return { ...p, lucro, pct, flag: lucro < 0 ? "prejuizo" as const : pct < lowPct ? "baixa" as const : null };
  });
}
export function marginSummary(rows: MarginView[], d: MarginData) {
  const receita = rows.reduce((a, r) => a + r.receita, 0), lucro = rows.reduce((a, r) => a + r.lucro, 0);
  return { receita, lucro, pct: receita ? (lucro / receita) * 100 : null, cobertura: d.receita_total > 0 ? (d.receita_com_custo / d.receita_total) * 100 : 0, prejuizo: rows.filter((r) => r.flag === "prejuizo").reduce((a, r) => a - r.lucro, 0) };
}
/** Preço que devolve a margem desejada, mantendo o custo médio do período. */
export const priceFor = (r: MarginRow, targetPct: number) => (r.unidades > 0 && targetPct < 100 ? r.custo / r.unidades / (1 - targetPct / 100) : null);
