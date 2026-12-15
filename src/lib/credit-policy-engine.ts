export type CreditDecision = "APROVADO" | "APROVADO COM RESSALVAS" | "EM ATENÇÃO" | "REPROVADO";
export type CreditPolicyInput = {
  documentType: "cnpj" | "cpf" | string;
  requestedAmount: number;
  entryAmount: number;
  requestedTermsDays: number[];
  serasaLimit?: number | null;
  serasaScore?: number | null;
  internalScore?: number | null;
  bureauDocumentPresent: boolean;
  bureauDocumentCurrent?: boolean;
  identityMatch?: boolean;
};
export type CreditPolicyResult = {
  decision: CreditDecision;
  blockers: string[];
  warnings: string[];
  requiredActions: string[];
  policy: { eligibleForInvoicing: boolean; minimumAmount: number; maximumTermsDays: number | null; entryRequired: boolean };
  exposure: { requestedAmount: number; entryAmount: number; financedAmount: number };
};

/**
 * Deterministic guardrail for the existing commercial policy.
 * It deliberately does not invent a Serasa score cutoff or treat share capital
 * as liquidity. Final credit approval remains a human-controlled decision.
 */
export function evaluateCreditPolicy(input: CreditPolicyInput): CreditPolicyResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const requiredActions: string[] = [];
  const amount = Number.isFinite(input.requestedAmount) ? Math.max(0, input.requestedAmount) : 0;
  const entry = Number.isFinite(input.entryAmount) ? Math.max(0, input.entryAmount) : 0;
  const financed = Math.max(0, amount - entry);
  const cnpj = String(input.documentType).toLowerCase() === "cnpj";
  const minimumAmount = 5000;
  const maximumTermsDays = amount > 5000 && amount <= 20000 ? 90 : amount > 20000 ? 90 : null;

  if (!cnpj) blockers.push("A política comercial não permite faturamento a prazo para pessoa física.");
  if (amount <= minimumAmount) {
    blockers.push("O valor solicitado não supera o piso de R$ 5.000,00 exigido para faturamento a prazo.");
    requiredActions.push("Solicitar novo orçamento acima de R$ 5.000,00 ou utilizar modalidade à vista/cartão conforme a política vigente.");
  }
  if (cnpj && amount > minimumAmount && entry <= 0) {
    blockers.push("A política exige entrada inicial para faturamento a prazo.");
    requiredActions.push("Definir e comprovar a entrada antes da liberação.");
  }
  if (maximumTermsDays !== null && input.requestedTermsDays.some((day) => day > maximumTermsDays)) {
    blockers.push(`O prazo solicitado excede o limite conservador de ${maximumTermsDays} dias aplicável às faixas sobrepostas da política atual.`);
    requiredActions.push("Ajustar o cronograma de parcelas ao prazo permitido ou obter revisão formal da política pela diretoria.");
  }
  if (!input.bureauDocumentPresent) {
    warnings.push("Não foi anexado relatório atual de bureau (Serasa/SPC/Boa Vista).");
    requiredActions.push("Anexar relatório Serasa Experian em PDF, legível e atualizado.");
  } else if (input.bureauDocumentCurrent === false) {
    warnings.push("O relatório de bureau foi identificado como desatualizado.");
    requiredActions.push("Solicitar relatório Serasa Experian atualizado em PDF.");
  }
  if (input.identityMatch === false) {
    blockers.push("Os documentos não correspondem de forma consistente à empresa solicitante.");
    requiredActions.push("Corrigir ou confirmar a identidade/CNPJ antes de qualquer decisão.");
  }
  if (input.serasaLimit != null && Number.isFinite(input.serasaLimit) && financed > input.serasaLimit) {
    warnings.push("A exposição financiada supera o limite recomendado no relatório de bureau.");
    requiredActions.push("Submeter a operação à reanálise reforçada e justificar documentalmente a diferença em relação ao limite Serasa.");
  }
  if (input.serasaScore != null && input.internalScore != null && input.serasaScore !== input.internalScore) {
    warnings.push("O score documental do bureau diverge do score estimado interno; os valores devem permanecer separados e a evidência documental deve prevalecer.");
  }

  const decision: CreditDecision = blockers.length
    ? "REPROVADO"
    : warnings.length
      ? "EM ATENÇÃO"
      : "EM ATENÇÃO"; // A rule engine never grants final credit approval.
  return {
    decision,
    blockers,
    warnings,
    requiredActions: [...new Set(requiredActions)],
    policy: { eligibleForInvoicing: blockers.length === 0, minimumAmount, maximumTermsDays, entryRequired: cnpj && amount > minimumAmount },
    exposure: { requestedAmount: amount, entryAmount: Math.min(entry, amount), financedAmount: financed },
  };
}
