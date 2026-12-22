import type { SoldRow } from "./productMoves";

/** Ordem de produtos por venda, para decidir por onde começar a melhorar o site. */
export type RankMode = "mais" | "menos" | "parou";
export interface Ranked { sku: string; name: string; year: number; recent: number; before: number; value: number; stock: number | null; last: string | null }
const DAY = 86_400_000, num = (s: string) => Math.floor(Date.parse(s.slice(0, 10)) / DAY);
export function salesRank(rows: SoldRow[], stock: Map<string, number | null>, mode: RankMode, now = new Date()): Ranked[] {
  const today = num(now.toLocaleDateString("sv-SE")), m = new Map<string, Ranked & { oldValue: number }>(); let oldest = today;
  const at = (sku: string) => m.get(sku) ?? m.set(sku, { sku, name: "", year: 0, recent: 0, before: 0, value: 0, oldValue: 0, stock: stock.get(sku) ?? null, last: null }).get(sku)!;
  for (const r of rows) {
    const sku = String(r.sku || "").trim(), q = Number(r.quantidade) || 0, d = num(r.data_pedido), v = Number(r.valor_faturavel) || 0; if (!sku || !(q > 0)) continue;
    const g = at(sku); g.name ||= String(r.descricao || ""); oldest = Math.min(oldest, d); if (!g.last || r.data_pedido > g.last) g.last = r.data_pedido.slice(0, 10);
    if (d > today - 365) { g.year += q; g.value += v; } if (d > today - 90) g.recent += q; else { g.before += q; g.oldValue += v; }
  }
  if (mode === "mais") return [...m.values()].filter((g) => g.year > 0).sort((a, b) => b.year - a.year || b.value - a.value);
  if (mode === "menos") { for (const [sku, q] of stock) if ((q ?? 0) > 0) at(sku.trim()); return [...m.values()].filter((g) => (g.stock ?? 0) > 0).sort((a, b) => a.year - b.year || (b.stock ?? 0) - (a.stock ?? 0)); }
  // Vendia com frequência e, nos últimos 90 dias, vende menos de um quarto do ritmo de antes.
  const spans = Math.max(1, (today - 90 - oldest) / 90);
  return [...m.values()].filter((g) => g.before >= 5 && g.recent < (g.before / spans) * 0.25).sort((a, b) => b.oldValue - a.oldValue);
}
