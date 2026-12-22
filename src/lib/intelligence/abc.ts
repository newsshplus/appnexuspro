/** Curva ABC por unidades vendidas (fonte oficial: fn_demanda_sku) com tendência contra o período anterior e cobertura de estoque. */
export interface SkuQty { sku: string; quantidade: number; pedidos?: number }
export interface AbcRow {
  sku: string; name: string; qty: number; share: number; cum: number; cls: "A" | "B" | "C";
  prevQty: number; trendPct: number | null; stock: number | null; coverDays: number | null; flags: string[];
}

export function buildAbc(cur: SkuQty[], prev: SkuQty[], stock: Map<string, number>, names: Map<string, string>, days: number): AbcRow[] {
  const prevMap = new Map(prev.map((p) => [String(p.sku).trim(), p.quantidade]));
  const rows = cur.filter((r) => r.sku && r.quantidade > 0).sort((a, b) => b.quantidade - a.quantidade);
  const total = rows.reduce((a, r) => a + r.quantidade, 0) || 1;
  let cum = 0;
  return rows.map((r) => {
    const sku = String(r.sku).trim();
    const share = (r.quantidade / total) * 100;
    cum += share;
    const cls: "A" | "B" | "C" = cum - share < 80 ? "A" : cum - share < 95 ? "B" : "C";
    const prevQty = prevMap.get(sku) ?? 0;
    const trendPct = prevQty > 0 ? ((r.quantidade - prevQty) / prevQty) * 100 : null;
    const st = stock.has(sku) ? stock.get(sku)! : null;
    const perDay = r.quantidade / Math.max(1, days);
    const coverDays = st != null && perDay > 0 ? st / perDay : null;
    const flags: string[] = [];
    if (cls === "A" && trendPct != null && trendPct <= -30) flags.push("Item A em queda");
    if (cls === "A" && coverDays != null && coverDays < 15) flags.push("Estoque curto (< 15 dias)");
    if (trendPct != null && trendPct >= 50 && r.quantidade >= 5) flags.push("Em alta");
    if (cls === "C" && st != null && st > 0 && trendPct != null && trendPct <= -50) flags.push("Perdendo giro com estoque");
    return { sku, name: names.get(sku) || "", qty: r.quantidade, share, cum, cls, prevQty, trendPct, stock: st, coverDays, flags };
  });
}
