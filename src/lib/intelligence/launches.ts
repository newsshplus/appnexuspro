import type { SoldRow } from "./productMoves";

/** Compara cada produto novo com os lançamentos anteriores da própria loja, na mesma idade. */
export interface Launch { sku: string; name: string; start: string; age: number; units: number; revenue: number; orders: number; typical: number; better: number; stock: number | null; weeks: number | null; verdict: "continuar" | "observar" | "parar" | "cedo"; why: string }
export interface LaunchView { list: Launch[]; reference: number }
const DAY = 86_400_000, num = (s: string) => Math.floor(Date.parse(s.slice(0, 10)) / DAY), iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export function launches(rows: SoldRow[], stock: Map<string, number | null>, now = new Date(), recent = 120): LaunchView | null {
  const today = num(now.toLocaleDateString("sv-SE")), m = new Map<string, { name: string; first: number; days: { d: number; q: number; v: number }[] }>(); let oldest = Infinity;
  for (const r of rows) { const sku = String(r.sku || "").trim(), q = Number(r.quantidade) || 0, d = num(r.data_pedido); if (!sku || !(q > 0)) continue; oldest = Math.min(oldest, d); const g = m.get(sku) ?? { name: "", first: d, days: [] }; g.name ||= String(r.descricao || ""); g.first = Math.min(g.first, d); g.days.push({ d, q, v: Number(r.valor_faturavel) || 0 }); m.set(sku, g); }
  // Sem 6 meses de histórico não dá para saber se o produto é novo ou se só faltava o registro.
  if (oldest > today - 180) return null;
  const start = oldest + 90, at = (g: { first: number; days: { d: number; q: number }[] }, age: number) => g.days.reduce((a, x) => (x.d < g.first + age ? a + x.q : a), 0);
  const past = [...m.values()].filter((g) => g.first >= start && g.first <= today - 30), list: Launch[] = [];
  for (const [sku, g] of m) {
    if (g.first < Math.max(start, today - recent)) continue;
    const age = today - g.first + 1, cut = Math.min(age, 30), others = past.filter((x) => x !== g), units = at(g, cut), peers = others.map((x) => at(x, cut)).sort((a, b) => a - b);
    if (others.length < 10) continue;
    const typical = peers[peers.length >> 1], better = (peers.filter((v) => v < units).length + peers.filter((v) => v === units).length / 2) / peers.length, st = stock.get(sku) ?? null;
    const all = g.days.reduce((a, x) => a + x.q, 0), last30 = g.days.reduce((a, x) => (x.d > today - 30 ? a + x.q : a), 0), rate = last30 / Math.min(30, age) * 7, weeks = st != null && rate > 0 ? Math.max(0, st) / rate : null, out = st != null && st <= 0;
    // Uma venda a mais ou a menos não pode decidir: só para quem ficou abaixo do comum e já não vende.
    const verdict = age < 30 ? "cedo" as const : better >= 0.6 && all >= 3 ? "continuar" as const : better <= 0.3 && last30 <= 1 && !out ? "parar" as const : "observar" as const;
    list.push({ sku, name: g.name || sku, start: iso(g.first), age, units, revenue: g.days.reduce((a, x) => a + x.v, 0), orders: g.days.length, typical, better: better * 100, stock: st, weeks, verdict,
      why: verdict === "cedo" ? `Faltam ${30 - age} dias para completar 30.` : verdict === "continuar" ? (weeks != null && weeks < 6 ? `Vende bem e o estoque dura ${Math.round(weeks)} semanas: repor.` : "Vende mais que a maioria dos lançamentos.") : verdict === "parar" ? "Vendeu pouco e quase parou: não recomprar e liquidar o que sobrou." : out ? "Está sem estoque: não dá para julgar." : "Resultado parecido com o comum: melhorar anúncio e página antes de recomprar." });
  }
  const order = { parar: 0, continuar: 1, observar: 2, cedo: 3 };
  return { list: list.sort((a, b) => order[a.verdict] - order[b.verdict] || b.revenue - a.revenue), reference: past.length };
}
