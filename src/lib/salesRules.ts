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

/**
 * Valor faturado = valor SEM frete (regra definida pela diretoria para cards, ranking e metas).
 * Não cai para o valor total: pedido sem "valor sem frete" conta zero (e aparece no aviso de qualidade de dados).
 */
export function saleValue(row: any): number {
  return Number(row?.valor_sem_frete) || Number(row?.valorSemFrete) || 0;
}
