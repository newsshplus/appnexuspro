/**
 * Alerta "vai faltar antes do navio chegar" (Compras China).
 * Só LÊ dados já calculados (estoque atual, vendas 90d, previsão do navio): não altera nenhuma fórmula existente.
 * Cobertura = estoque ÷ (vendas 90d ÷ 90), a mesma base de ritmo usada na sugestão de recompra.
 */
export type StockoutInput = {
  sku: string; nome: string; fornecedor: string; quote: string;
  previsao: string;          // dd/mm/aaaa (previsão do navio)
  chegadaGalpao?: string;    // dd/mm/aaaa quando já chegou
  qtyComing: number | null;  // quantidade desta compra
  stock: number | null;      // estoque atual (null = desconhecido)
  qty90: number | null;      // vendas dos últimos 90 dias
};

export type StockoutRisk = {
  sku: string; nome: string; fornecedor: string; quote: string;
  stock: number; dailySales: number; coverDays: number;
  stockoutDate: Date | null; arrivalDate: Date | null; gapDays: number | null;
  qtyComing: number; severity: "alta" | "media";
  kind: "sem_estoque" | "falta_antes" | "sem_previsao";
  message: string;
};

const DAY = 86400000;

export function parseBrDate(s: string | undefined | null): Date | null {
  const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d;
}

const fmt = (d: Date) => d.toLocaleDateString("pt-BR");

/** bufferDays = dias entre o navio chegar ao porto e o produto estar disponível para venda (desembaraço + transporte). */
export function computeStockoutRisks(inputs: StockoutInput[], opts: { bufferDays?: number; now?: Date; horizonDays?: number } = {}): StockoutRisk[] {
  const now = opts.now ?? new Date();
  const buffer = Math.max(0, opts.bufferDays ?? 20);
  const horizon = opts.horizonDays ?? 90;
  const bySku = new Map<string, StockoutInput[]>();
  for (const i of inputs) {
    if (!i.sku || i.stock === null || i.qty90 === null) continue;
    if (i.chegadaGalpao) continue; // já chegou: não é "a caminho"
    (bySku.get(i.sku) ?? bySku.set(i.sku, []).get(i.sku)!).push(i);
  }
  const out: StockoutRisk[] = [];
  for (const [sku, list] of bySku) {
    const base = list[0];
    const dailySales = (base.qty90 || 0) / 90;
    if (dailySales <= 0) continue; // sem giro: sem risco de falta
    const stock = Math.max(0, base.stock || 0);
    const coverDays = stock / dailySales;
    const stockoutDate = new Date(now.getTime() + coverDays * DAY);
    // Chegada mais próxima (previsão + folga); compras sem previsão contam como "sem previsão".
    const dated = list.map((l) => ({ l, d: parseBrDate(l.previsao) })).filter((x) => x.d).map((x) => ({ l: x.l, arrival: new Date(x.d!.getTime() + buffer * DAY) }));
    dated.sort((a, b) => a.arrival.getTime() - b.arrival.getTime());
    const next = dated[0];
    const qtyComing = list.reduce((s, l) => s + (l.qtyComing || 0), 0);
    const common = { sku, nome: base.nome, fornecedor: next?.l.fornecedor ?? base.fornecedor, quote: next?.l.quote ?? base.quote, stock, dailySales, coverDays, qtyComing };
    if (!next) {
      if (coverDays <= horizon / 2) out.push({ ...common, stockoutDate, arrivalDate: null, gapDays: null, severity: coverDays <= 15 ? "alta" : "media", kind: "sem_previsao",
        message: `Estoque dura ~${Math.floor(coverDays)} dias (acaba por ${fmt(stockoutDate)}) e a compra em andamento não tem previsão de navio.` });
      continue;
    }
    const gap = Math.ceil((next.arrival.getTime() - stockoutDate.getTime()) / DAY);
    if (stock <= 0) {
      const wait = Math.max(0, Math.ceil((next.arrival.getTime() - now.getTime()) / DAY));
      out.push({ ...common, stockoutDate: now, arrivalDate: next.arrival, gapDays: wait, severity: "alta", kind: "sem_estoque",
        message: `Já sem estoque; disponível só por volta de ${fmt(next.arrival)} (~${wait} dias de espera).` });
    } else if (gap > 0) {
      out.push({ ...common, stockoutDate, arrivalDate: next.arrival, gapDays: gap, severity: gap > 14 ? "alta" : "media", kind: "falta_antes",
        message: `Estoque acaba por ${fmt(stockoutDate)} e a mercadoria só fica disponível por volta de ${fmt(next.arrival)}: ~${gap} dias sem produto.` });
    }
  }
  return out.sort((a, b) => (a.severity === b.severity ? (b.gapDays ?? 0) - (a.gapDays ?? 0) : a.severity === "alta" ? -1 : 1));
}
