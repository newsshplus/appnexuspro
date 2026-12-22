/** Sazonalidade por mês do ano a partir das unidades vendidas (fn_sazonalidade_sku). Só leitura. */
export interface SeasonData { geral: Record<string, number>; produtos: { sku: string; nome: string | null; total: number; meses: Record<string, number> }[] }
export interface SeasonIndex { index: (number | null)[]; years: number; perYear: number[][]; monthlyAvg: number }
export interface SeasonRow { sku: string; name: string; index: number; years: number; confirmed: boolean; expected: number; typical: number; curve: (number | null)[] }

const ym = (y: number, m0: number) => { const d = new Date(Date.UTC(y, m0, 1)); return d.toISOString().slice(0, 7); };

/**
 * Divide os meses completos em blocos de 12 (cada bloco tem cada mês uma vez) e compara o mês com a média do seu bloco:
 * assim o crescimento da empresa de um ano para o outro não vira "sazonalidade". Blocos anteriores à 1ª venda não contam.
 */
export function seasonIndex(meses: Record<string, number>, now = new Date(), maxYears = 3): SeasonIndex {
  const sold = Object.keys(meses).filter((k) => Number(meses[k]) > 0).sort();
  const perYear: number[][] = [];
  let monthlyAvg = 0;
  for (let b = 0; b < maxYears; b++) {
    const keys = Array.from({ length: 12 }, (_, i) => ym(now.getFullYear(), now.getMonth() - 12 * (b + 1) + i));
    if (!sold.length || sold[0] > keys[0]) break;
    const avg = keys.reduce((a, k) => a + (Number(meses[k]) || 0), 0) / 12;
    if (avg <= 0) continue;
    if (b === 0) monthlyAvg = avg;
    const line = new Array(12).fill(0);
    keys.forEach((k) => { line[Number(k.slice(5)) - 1] = (Number(meses[k]) || 0) / avg; });
    perYear.push(line);
  }
  const index = Array.from({ length: 12 }, (_, m) => (perYear.length ? perYear.reduce((a, l) => a + l[m], 0) / perYear.length : null));
  return { index, years: perYear.length, perYear, monthlyAvg };
}

/** Produtos que sobem (ou caem) no mês escolhido (1 a 12). "Confirmado" = o movimento se repetiu em 2 anos ou mais. */
export function seasonalFor(data: SeasonData, month: number, now = new Date(), minUnits = 24): { up: SeasonRow[]; down: SeasonRow[] } {
  const all: SeasonRow[] = [];
  for (const p of data.produtos) {
    if (Number(p.total) < minUnits) continue;
    const s = seasonIndex(p.meses, now);
    const v = s.index[month - 1];
    if (v == null || !s.monthlyAvg) continue;
    const every = (t: (x: number) => boolean) => s.years >= 2 && s.perYear.every((l) => t(l[month - 1]));
    all.push({ sku: p.sku, name: p.nome || p.sku, index: v, years: s.years, confirmed: v > 1 ? every((x) => x >= 1.2) : every((x) => x <= 0.8), expected: Math.round(s.monthlyAvg * v), typical: Math.round(s.monthlyAvg * 10) / 10, curve: s.index });
  }
  const rank = (r: SeasonRow) => Math.abs(r.expected - r.typical) * (r.confirmed ? 2 : 1);
  return {
    up: all.filter((r) => r.index >= 1.3 && r.expected - r.typical >= 1).sort((a, b) => rank(b) - rank(a)),
    down: all.filter((r) => r.index <= 0.6 && r.typical - r.expected >= 1).sort((a, b) => rank(b) - rank(a)),
  };
}
