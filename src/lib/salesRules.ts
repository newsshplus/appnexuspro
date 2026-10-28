/**
 * Regra de faturamento válido (a mesma de Metas e do painel de saúde do negócio):
 * conta apenas pedidos com status "Faturada". Cancelada, Devolvida, Dev. Integ., Dev. Parc. e qualquer outro
 * status (pendente, em análise…) ficam de fora, assim como vendas da categoria "Interna".
 * Linha sem status é tratada como faturada (a página de relatórios já faz esse padrão ao importar).
 */
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function isCountableSale(row: any): boolean {
  if (norm(row?.categoria) === "interna") return false;
  const status = norm(row?.status);
  return status === "" || status === "faturada";
}

/** Valor da venda sem frete; cai para o total quando o valor sem frete não existe ou é zero. */
export function saleValue(row: any): number {
  const v = Number(row?.valor_sem_frete) || Number(row?.valorSemFrete) || Number(row?.valor_total) || Number(row?.valorItens) || 0;
  return v;
}
