type MagentoResult = {
  success?: boolean;
  skipped?: boolean;
  error?: string;
  message?: string;
  warning?: string | null;
};

export function magentoResultFailure(result: MagentoResult | null | undefined): string | null {
  if (!result) return "O servidor não confirmou a operação Magento.";
  if (result.error) return result.error;
  if (/simulad[ao]|mock/i.test(result.message || "")) return "O servidor executou apenas um teste simulado, sem consultar a loja Magento. Esse teste não confirma a conexão.";
  if (result.warning) return result.warning;
  if (result.skipped || result.success === false) return result.message || "O servidor não concluiu a operação Magento.";
  return null;
}