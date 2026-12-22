import { whyChanged, type SaleRow } from "./growth";
import { cancellations, type CancelSale } from "./cancellations";
import { familyOf } from "./crossSell";
import type { CompanyForecast } from "./companyForecast";
import type { Decision } from "./decisions";
import type { SoldRow } from "./productMoves";

export interface Block { title: string; text?: string[]; head?: string[]; rows?: string[][] }
interface Totals { faturado: number; pedidos: number; canais: { canal: string; faturado: number }[] }
export interface ReportInput { month: string; now: Totals; before: Totals; lastYear: Totals; rows?: SaleRow[]; items?: SoldRow[]; cancel?: CancelSale[]; next?: CompanyForecast | null; actions: Decision[]; missing: string[] }
const M = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const monthName = (k: string) => `${M[Number(k.slice(5)) - 1]} de ${k.slice(0, 4)}`;
/** As fontes do PDF não têm o sinal de menos tipográfico. */
const brl = (v: number) => `${v < 0 ? "-" : ""}R$ ${Math.abs(Math.round(v)).toLocaleString("pt-BR")}`, diff = (a: number, b: number) => (b > 0 ? `${a >= b ? "+" : "-"}${Math.abs(Math.round((a / b - 1) * 100))}%` : "sem base");
const CAUSE = { clientes: "quantidade de clientes", frequencia: "pedidos por cliente", ticket: "valor de cada pedido" } as const;

/** Conteúdo do relatório do mês, sem nome de cliente. Seção sem dados confiáveis não aparece e é citada no fim. */
export function monthlyReport(d: ReportInput): Block[] {
  const { now: a, before: b, lastYear: y, month } = d, end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0, 12)), days = end.getUTCDate(), out: Block[] = [], inMonth = (s: string) => s.slice(0, 7) === month;
  out.push({ title: "Resultado do mês", head: ["", "Mês", "Mês anterior", "Mesmo mês do ano passado"], rows: [
    ["Faturado", brl(a.faturado), `${brl(b.faturado)} (${diff(a.faturado, b.faturado)})`, y.faturado ? `${brl(y.faturado)} (${diff(a.faturado, y.faturado)})` : "sem vendas"],
    ["Pedidos", String(a.pedidos), `${b.pedidos} (${diff(a.pedidos, b.pedidos)})`, y.pedidos ? `${y.pedidos} (${diff(a.pedidos, y.pedidos)})` : "sem vendas"],
    ["Valor médio", brl(a.pedidos ? a.faturado / a.pedidos : 0), brl(b.pedidos ? b.faturado / b.pedidos : 0), y.pedidos ? brl(y.faturado / y.pedidos) : "sem vendas"]] });
  if (d.rows) {
    const text: string[] = [];
    for (const [base, label] of [["ano", "Contra um ano antes"], ["antes", `Contra os ${days} dias anteriores`]] as const) { const w = whyChanged(d.rows, days, base, end); if (w) text.push(`${label}: ${w.diff >= 0 ? "subiu" : "caiu"} ${brl(Math.abs(w.diff))}. Causas: ${w.effects.map((e) => `${CAUSE[e.id]} ${e.value >= 0 ? "somou" : "tirou"} ${brl(Math.abs(e.value))}`).join("; ")}.`); }
    if (text.length) out.push({ title: "Por que a venda mudou", text });
  }
  const chan = new Map(b.canais.map((c) => [c.canal, c.faturado]));
  if (a.canais.length) out.push({ title: "Canais", head: ["Canal", "Faturado", "Contra o mês anterior"], rows: [...a.canais].sort((p, q) => q.faturado - p.faturado).slice(0, 10).map((c) => [c.canal, brl(c.faturado), diff(c.faturado, chan.get(c.canal) || 0)]) });
  const top = (m: Map<string, [number, number]>) => [...m].sort((p, q) => q[1][0] - p[1][0]).slice(0, 10), add = (m: Map<string, [number, number]>, k: string, v: number, n = 1) => { const g = m.get(k) ?? [0, 0]; g[0] += v; g[1] += n; m.set(k, g); };
  if (d.rows) {
    const s = new Map<string, [number, number]>(), first = new Map<string, string>(); d.rows.forEach((r) => { if (!first.has(r.key) || r.date < first.get(r.key)!) first.set(r.key, r.date); });
    const mine = d.rows.filter((r) => inMonth(r.date)); mine.forEach((r) => add(s, r.seller || "Sem vendedor", r.value));
    out.push({ title: "Vendedores", head: ["Vendedor", "Faturado", "Vendas"], rows: top(s).map(([k, g]) => [k, brl(g[0]), String(g[1])]) });
    const fresh = mine.filter((r) => inMonth(first.get(r.key)!)), who = new Set(mine.map((r) => r.key)), nw = new Set(fresh.map((r) => r.key));
    out.push({ title: "Clientes", text: [`${who.size} clientes compraram no mês. ${nw.size} compraram pela primeira vez e trouxeram ${brl(fresh.reduce((x, r) => x + r.value, 0))}.`] });
  }
  if (d.items) { const f = new Map<string, [number, number]>(); d.items.filter((r) => inMonth(r.data_pedido)).forEach((r) => add(f, familyOf(r.descricao) || "outros", Number(r.valor_faturavel) || 0, Number(r.quantidade) || 0)); if (f.size) out.push({ title: "Tipos de produto (pedidos do Magento)", head: ["Tipo", "Vendido", "Unidades"], rows: top(f).map(([k, g]) => [k, brl(g[0]), String(Math.round(g[1]))]) }); }
  if (d.cancel) { const c = cancellations(d.cancel, `${month}-01`), l = c.list.filter((x) => inMonth(x.date)), v = l.reduce((x, i) => x + i.value, 0), back = l.reduce((x, i) => x + i.back, 0); out.push({ title: "Cancelamentos e devoluções", text: [l.length ? `${l.length} pedidos, somando ${brl(v)}. Os mesmos clientes recompraram ${brl(back)} em até 60 dias. Perda real: ${brl(v - back)}.` : "Nenhum no mês."] }); }
  if (d.next) out.push({ title: "Previsão dos próximos meses", head: ["Mês", "Previsto", "Faixa provável"], rows: d.next.months.map((m) => [monthName(m.month), brl(m.value), `${brl(m.low)} a ${brl(m.high)}`]), text: d.next.errorPct != null ? [`Testada em ${d.next.tested} meses já fechados, errou em média ${Math.round(d.next.errorPct)}%.`] : ["Ainda sem meses suficientes para medir o erro."] });
  if (d.actions.length) out.push({ title: "Próximas ações, pelo valor em 90 dias", head: ["Ação", "Valor", "Como foi calculado"], rows: d.actions.map((x) => [x.title, brl(x.value), x.why]), text: ["Situação de hoje, e não do fim do mês. Os valores são estimativas e podem se sobrepor: não some."] });
  if (d.missing.length) out.push({ title: "Observação", text: [`Não foi possível ler agora: ${d.missing.join(", ")}.`] });
  return out;
}

/** Desenha as seções em um PDF A4 com texto de verdade, que dá para copiar e pesquisar. */
export async function downloadReport(month: string, blocks: Block[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF("p", "mm", "a4"), W = pdf.internal.pageSize.getWidth() - 28, H = pdf.internal.pageSize.getHeight(); let y = 20;
  const clean = (s: string) => s.replace(/\u2212/g, "-").replace(/[\u00a0\u202f]/g, " "), room = (h: number) => { if (y + h > H - 16) { pdf.addPage(); y = 20; } };
  pdf.setFont("helvetica", "bold").setFontSize(17).text(clean(`Relatório de ${monthName(month)}`), 14, y); y += 6;
  pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(110).text(`NexusPro. Gerado em ${new Date().toLocaleDateString("pt-BR")}. Vendas faturadas pela regra oficial.`, 14, y).setTextColor(20); y += 9;
  for (const b of blocks) {
    room(b.rows ? 32 : 18); pdf.setFont("helvetica", "bold").setFontSize(12).text(clean(b.title), 14, y); y += 5; pdf.setFont("helvetica", "normal").setFontSize(9.5);
    for (const t of b.text || []) { const lines = pdf.splitTextToSize(clean(t), W) as string[]; room(lines.length * 4.6); pdf.text(lines, 14, y); y += lines.length * 4.6 + 1; }
    if (b.rows?.length) { autoTable(pdf, { startY: y, head: b.head ? [b.head.map(clean)] : undefined, body: b.rows.map((r) => r.map(clean)), margin: { left: 14, right: 14, bottom: 16 }, styles: { fontSize: 8.5, cellPadding: 1.6, minCellWidth: 22 }, headStyles: { fillColor: [30, 34, 42] } }); y = (pdf as any).lastAutoTable.finalY + 3; }
    y += 5;
  }
  const n = pdf.getNumberOfPages(); for (let i = 1; i <= n; i++) pdf.setPage(i).setFontSize(8).setTextColor(130).text(`${i} de ${n}`, W + 14, H - 8, { align: "right" });
  pdf.save(`relatorio-${month}.pdf`);
}
