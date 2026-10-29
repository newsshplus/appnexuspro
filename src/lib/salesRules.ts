/**
 * Regra ÚNICA de faturamento. A fonte oficial é o banco (colunas geradas em sales_orders:
 * is_faturavel, valor_faturavel, status_class — migration 20261102_faturamento_fonte_unica.sql).
 * Estas funções apenas LEEM essas colunas; o espelho em JS só existe para linhas que ainda não
 * trazem as colunas (cache antigo, dados de planilha em memória) e segue exatamente a mesma regra:
 *   - só "Faturada" (status vazio = Faturada); categoria "Interna" nunca conta;
 *   - valor = valor_sem_frete (sem fallback para valor_total);
 *   - devolução = Devolvida / Dev. Integ. / Dev. Parc.
 */
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export type StatusClass = "faturada" | "cancelada" | "devolvida" | "outro";

export function statusClass(row: any): StatusClass {
  if (row?.status_class) return row.status_class as StatusClass;
  const s = norm(row?.status);
  if (s === "" || s === "faturada") return "faturada";
  if (s.startsWith("cancel")) return "cancelada";
  if (s.startsWith("dev")) return "devolvida";
  return "outro";
}

export function isCountableSale(row: any): boolean {
  if (typeof row?.is_faturavel === "boolean") return row.is_faturavel;
  return statusClass(row) === "faturada" && norm(row?.categoria) !== "interna";
}

export const isReturnSale = (row: any): boolean => statusClass(row) === "devolvida" && norm(row?.categoria) !== "interna";

export function saleValue(row: any): number {
  if (row?.valor_faturavel != null) return Number(row.valor_faturavel) || 0;
  return Number(row?.valor_sem_frete) || Number(row?.valorSemFrete) || 0;
}
