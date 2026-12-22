import type { SaleRow } from "./growth";

export type Gap = "contato" | "vendedor" | "produto" | "estado";
export interface GapView { id: Gap; n: number; pct: number; value: number; channels: { name: string; pct: number; n: number }[]; rows: (SaleRow & { state?: string })[] }
export const GAPS: Record<Gap, { label: string; harms: string; fix: string; bad: (r: SaleRow & { state?: string }) => boolean }> = {
  contato: { label: "Sem e-mail nem telefone", harms: "O cliente não entra na recuperação, na ficha 360 nem na oferta.", fix: "Preencha o número do pedido do Magento na planilha de vendas (coluna requisição do parceiro). Venda de marketplace não traz contato.", bad: (r) => !r.email && !r.phone },
  vendedor: { label: "Sem vendedor", harms: "A venda não entra na carteira, na comparação nem na distribuição de clientes.", fix: "Preencha o vendedor na planilha antes de importar.", bad: (r) => !r.seller },
  produto: { label: "Sem produto ligado", harms: "Fica fora da oferta, do que vende junto e do motivo da compra.", fix: "Atualize os pedidos do Magento e confira se a venda tem o número do pedido.", bad: (r) => !r.product },
  estado: { label: "Sem estado", harms: "Não aparece no mapa nem no alcance por região.", fix: "Preencha o estado na planilha de vendas.", bad: (r) => !r.state },
};
/** O que falta nas vendas dos últimos `days` dias, com o valor afetado e os canais onde mais acontece. */
export function dataGaps(all: (SaleRow & { state?: string })[], days = 180, now = new Date()): { total: number; gaps: GapView[] } {
  const from = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10), rows = all.filter((r) => r.date >= from), per = new Map<string, number>();
  rows.forEach((r) => per.set(r.channel || "Sem canal", (per.get(r.channel || "Sem canal") || 0) + 1));
  return { total: rows.length, gaps: (Object.keys(GAPS) as Gap[]).map((id): GapView => {
    const bad = rows.filter(GAPS[id].bad), m = new Map<string, number>(); bad.forEach((r) => m.set(r.channel || "Sem canal", (m.get(r.channel || "Sem canal") || 0) + 1));
    return { id, n: bad.length, pct: rows.length ? (bad.length / rows.length) * 100 : 0, value: bad.reduce((a, r) => a + r.value, 0), rows: bad, channels: [...m].map(([name, n]) => ({ name, n, pct: (n / per.get(name)!) * 100 })).sort((a, b) => b.n - a.n).slice(0, 3) };
  }).sort((a, b) => b.value - a.value) };
}
