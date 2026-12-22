// Motor de regras de crédito: determinístico, independente da IA.
// A IA escreve o parecer, mas NUNCA pode decidir acima do teto (maxDecision) calculado aqui.
// Faixas e pisos são os da política comercial vigente (Admin > Regras de pagamento do Score) e podem
// ser sobrescritos em system_settings `credit_policy_config` (JSON parcial de DEFAULT_POLICY_CONFIG).

export const POLICY_VERSION = "2026-12-22.1";

export type Decision = "APROVADO" | "APROVADO COM RESSALVAS" | "EM ATENÇÃO" | "REPROVADO";
export const DECISION_RANK: Record<Decision, number> = { "APROVADO": 0, "APROVADO COM RESSALVAS": 1, "EM ATENÇÃO": 2, "REPROVADO": 3 };

export type RiskClass = "muito baixo" | "baixo" | "moderado" | "elevado" | "muito elevado" | "indeterminado";

export interface PolicyConfig {
  /** Valor mínimo (exclusive) para faturar a prazo. */
  minFaturamento: number;
  /** Até este valor: no máximo 3 parcelas (30/60/90). Acima: até 4 (30/60/90/120), caso a caso. */
  maxValueThreeInstallments: number;
  maxInstallmentsHigh: number;
  /** Entrada mínima (%) para risco moderado ou pior. */
  minEntryPctModerate: number;
  /** Faixas do score (0 a 1000): >= valor => classe. */
  bands: { muitoBaixo: number; baixo: number; moderado: number; elevado: number };
  /** Empresa com menos anos que isto gera alerta; com menos de 1 ano limita a ressalvas. */
  youngCompanyYears: number;
}

export const DEFAULT_POLICY_CONFIG: PolicyConfig = {
  minFaturamento: 5000,
  maxValueThreeInstallments: 10000,
  maxInstallmentsHigh: 4,
  minEntryPctModerate: 30,
  bands: { muitoBaixo: 700, baixo: 550, moderado: 400, elevado: 300 },
  youngCompanyYears: 3,
};

export interface PolicyInput {
  documentType: string;
  amount: number;
  entryPct: number;
  installments: number;
  systemScore?: number | null;
  bureauScore?: number | null;
  bureauLimit?: number | null;
  openedAt?: string | null;
  capital?: number | null;
  hasRestrictions?: boolean | null;
  /** Exceções autorizadas por admin para este cliente (códigos de regra). Restrições e pessoa física nunca são liberadas. */
  exceptions?: { code: string; by: string; reason: string }[];
  /** Resultado do cruzamento de documentos (CNPJ e idade do orçamento). Divergências limitam a decisão a EM ATENÇÃO. */
  docChecks?: PolicyFinding[];
  /** Divergências a informar, sem limitar a decisão. */
  docAlerts?: PolicyFinding[];
  /** Quanto ainda cabe a prazo para este cliente (limite sugerido menos o que já deve). Sem valor: não foi calculado. */
  availableLimit?: number | null;
}

export const EXCEPTION_CODES = ["abaixo_do_piso", "sem_entrada", "prazo_acima_da_faixa", "acima_do_limite_bureau", "entrada_baixa", "sem_limite_disponivel"] as const;

export interface PolicyFinding { code: string; text: string }

export interface PolicyResult {
  version: string;
  maxDecision: Decision;
  riskClass: RiskClass;
  scoreUsed: { value: number | null; source: "bureau" | "sistema" | "nenhum" };
  bureauScore: number | null;
  systemScore: number | null;
  bureauLimit: number | null;
  amount: number;
  entryValue: number;
  financedValue: number;
  installments: number;
  installmentValue: number;
  /** Valor exposto: o que fica a prazo (a entrada só conta depois de recebida e compensada). */
  exposure: number;
  violations: PolicyFinding[];
  alerts: PolicyFinding[];
  counterProposal: string | null;
  pendingDocuments: string[];
  scenarios: { best: string; base: string; worst: string };
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const worse = (a: Decision, b: Decision): Decision => (DECISION_RANK[a] >= DECISION_RANK[b] ? a : b);

export function classifyRisk(score: number | null | undefined, cfg: PolicyConfig = DEFAULT_POLICY_CONFIG): RiskClass {
  if (score === null || score === undefined || !Number.isFinite(score)) return "indeterminado";
  if (score >= cfg.bands.muitoBaixo) return "muito baixo";
  if (score >= cfg.bands.baixo) return "baixo";
  if (score >= cfg.bands.moderado) return "moderado";
  if (score >= cfg.bands.elevado) return "elevado";
  return "muito elevado";
}

export function mergePolicyConfig(raw: unknown): PolicyConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_POLICY_CONFIG;
  const r = raw as Partial<PolicyConfig>;
  return { ...DEFAULT_POLICY_CONFIG, ...r, bands: { ...DEFAULT_POLICY_CONFIG.bands, ...(r.bands || {}) } };
}

export function evaluateCreditPolicy(input: PolicyInput, cfg: PolicyConfig = DEFAULT_POLICY_CONFIG, now: Date = new Date()): PolicyResult {
  const amount = Math.max(0, Number(input.amount) || 0);
  const entryPct = Math.min(100, Math.max(0, Number(input.entryPct) || 0));
  const installments = Math.max(1, Math.floor(Number(input.installments) || 1));
  const entryValue = round2(amount * entryPct / 100);
  const financedValue = round2(amount - entryValue);
  const violations: PolicyFinding[] = [];
  const alerts: PolicyFinding[] = [];
  let max: Decision = "APROVADO";
  const cap = (d: Decision) => { max = worse(max, d); };
  const excMap = new Map((input.exceptions || []).filter((e) => (EXCEPTION_CODES as readonly string[]).includes(e.code)).map((e) => [e.code, e]));
  /** Se a regra tem exceção autorizada, vira alerta com o nome de quem autorizou e não limita a decisão. */
  const rule = (code: string, text: string, decision: Decision, asViolation = true): boolean => {
    const ex = excMap.get(code);
    if (ex) { alerts.push({ code: `${code}_excecao`, text: `Exceção autorizada por ${ex.by} (${ex.reason}): ${text}` }); return false; }
    (asViolation ? violations : alerts).push({ code, text });
    cap(decision);
    return true;
  };
  let counter: string | null = null;

  const bureauScore = input.bureauScore ?? null;
  const systemScore = input.systemScore ?? null;
  const scoreValue = bureauScore ?? systemScore;
  const riskClass = classifyRisk(scoreValue, cfg);
  const bureauLimit = input.bureauLimit && input.bureauLimit > 0 ? input.bureauLimit : null;

  if (bureauScore !== null && systemScore !== null && Math.abs(bureauScore - systemScore) >= 100) {
    alerts.push({ code: "score_divergente", text: `Score do bureau (${bureauScore}) diverge do score estimado do sistema (${systemScore}). O score do documento é a referência.` });
  }
  for (const f of input.docChecks || []) { violations.push(f); cap("EM ATENÇÃO"); }
  alerts.push(...(input.docAlerts || []));
  if (bureauScore === null) {
    alerts.push({ code: "sem_bureau", text: "Score de bureau não identificado automaticamente no texto dos documentos (PDFs em imagem são lidos só pela IA). Sem relatório Serasa/SPC válido, o score do sistema é só uma estimativa de menor confiança: conferir ou solicitar relatório atualizado." });
    cap("APROVADO COM RESSALVAS");
  }

  if (input.hasRestrictions === true) {
    violations.push({ code: "restricoes", text: "Há restrições (protesto, PEFIN/REFIN, cheque ou ação) impeditivas segundo os documentos." });
    cap("REPROVADO");
  }

  const faturado = financedValue > 0;
  if (String(input.documentType).toLowerCase() === "cpf" && faturado) {
    violations.push({ code: "pessoa_fisica", text: "Faturamento para pessoa física não está disponível na empresa." });
    cap("REPROVADO");
    counter = "Vender à vista (Pix/boleto) ou no cartão em até 10x.";
  } else if (faturado && amount <= cfg.minFaturamento) {
    if (rule("abaixo_do_piso", `Faturamento a prazo só é permitido acima de ${brl(cfg.minFaturamento)}; o pedido é de ${brl(amount)}. Score e capital social não alteram essa regra.`, "REPROVADO")) {
      counter = "Pagamento à vista (Pix/boleto) ou cartão em até 10x, ou ampliar o pedido acima do piso e reanalisar.";
    }
  }

  if (faturado && (amount > cfg.minFaturamento || excMap.has("abaixo_do_piso"))) {
    if (entryPct <= 0 && rule("sem_entrada", "Entrada inicial é obrigatória no faturamento.", "EM ATENÇÃO")) {
      counter = counter || "Exigir entrada inicial antes de liberar o faturamento.";
    }
    const maxParcelas = amount <= cfg.maxValueThreeInstallments ? 3 : cfg.maxInstallmentsHigh;
    if (installments > maxParcelas) {
      if (rule("prazo_acima_da_faixa", `Prazo de ${installments} parcela(s) excede o máximo da faixa (${maxParcelas}) para ${brl(amount)}.`, "EM ATENÇÃO")) {
        counter = counter || `Reduzir para até ${maxParcelas} parcelas.`;
      }
    } else if (installments > 3) {
      alerts.push({ code: "prazo_caso_a_caso", text: "Prazo acima de 90 dias (30/60/90/120) é avaliado caso a caso pela diretoria." });
      cap("APROVADO COM RESSALVAS");
    }
  }

  if (faturado && (amount > cfg.minFaturamento || excMap.has("abaixo_do_piso"))) {
    // O risco limita a decisão; entrada alta é mitigador, não anula a classe.
    if (riskClass === "muito elevado") cap(bureauLimit !== null && financedValue <= bureauLimit ? "APROVADO COM RESSALVAS" : "EM ATENÇÃO");
    else if (riskClass === "elevado") cap("APROVADO COM RESSALVAS");
    else if (riskClass === "moderado" && entryPct < cfg.minEntryPctModerate) {
      rule("entrada_baixa", `Risco moderado pede entrada de pelo menos ${cfg.minEntryPctModerate}%; o pedido tem ${entryPct}%.`, "APROVADO COM RESSALVAS", false);
    }
    if (bureauLimit !== null && financedValue > bureauLimit) {
      rule("acima_do_limite_bureau", `Valor a prazo (${brl(financedValue)}) acima do limite sugerido pelo bureau (${brl(bureauLimit)}). Exige análise reforçada e comprovação de capacidade de pagamento; a entrada mitiga, mas não justifica aprovação automática.`, "EM ATENÇÃO", false);
      counter = counter || "Solicitar balanço, DRE e extratos para comprovar capacidade; ou reduzir o valor a prazo ao limite do bureau.";
    }
  }

  const available = input.availableLimit ?? null;
  if (faturado && available !== null && financedValue > available) {
    if (rule("sem_limite_disponivel", available > 0 ? `Valor a prazo (${brl(financedValue)}) acima do limite disponível para o cliente (${brl(available)}).` : "O cliente não tem limite disponível para compra a prazo.", "EM ATENÇÃO", true)) {
      counter = counter || (available > 0 && amount > cfg.minFaturamento ? `Aumentar a entrada para pelo menos ${brl(amount - available)}, ou reduzir o pedido.` : "Vender à vista (Pix/boleto) ou no cartão em até 10x.");
    }
  }

  if (input.openedAt) {
    const opened = new Date(input.openedAt);
    if (!Number.isNaN(opened.getTime())) {
      const years = (now.getTime() - opened.getTime()) / (365.25 * 86400000);
      if (years < 1) { alerts.push({ code: "empresa_recente", text: "Empresa com menos de 1 ano de atividade." }); if (faturado) cap("APROVADO COM RESSALVAS"); }
      else if (years < cfg.youngCompanyYears) alerts.push({ code: "empresa_jovem", text: `Empresa com ${years.toFixed(1)} anos de atividade; avaliar exposição com cautela.` });
    }
  }
  if (input.capital && input.capital > 0 && faturado) {
    alerts.push({ code: "capital_nao_e_caixa", text: `Capital social (${brl(input.capital)}) é valor registrado, não caixa disponível; não foi usado para aprovar.` });
    if (financedValue > input.capital) alerts.push({ code: "exposicao_maior_que_capital", text: "Valor a prazo maior que o capital social." });
  }

  const codes = new Set([...violations, ...alerts].map((f) => f.code));
  const pending: string[] = [];
  if (codes.has("sem_bureau")) pending.push("Relatório Serasa (ou SPC/Boa Vista) atualizado");
  if (codes.has("acima_do_limite_bureau") || codes.has("exposicao_maior_que_capital")) pending.push("Balanço patrimonial e DRE", "Extratos bancários dos últimos 3 a 6 meses", "Comprovante de faturamento");
  if (codes.has("empresa_recente") || codes.has("empresa_jovem")) pending.push("Contrato social e última alteração contratual");
  if (codes.has("score_divergente")) pending.push("Esclarecimento sobre a divergência de score (relatório mais recente)");
  if (codes.has("sem_entrada")) pending.push("Comprovante da entrada inicial");
  if (codes.has("restricoes")) pending.push("Comprovante de regularização das restrições");
  if (codes.has("prazo_caso_a_caso")) pending.push("Aval/garantia dos sócios, se a diretoria autorizar o prazo");

  const installmentValue = round2(financedValue / installments);
  return {
    version: POLICY_VERSION,
    maxDecision: max,
    riskClass,
    scoreUsed: { value: scoreValue, source: bureauScore !== null ? "bureau" : systemScore !== null ? "sistema" : "nenhum" },
    bureauScore, systemScore, bureauLimit,
    amount, entryValue, financedValue, installments, installmentValue,
    exposure: financedValue,
    violations, alerts,
    counterProposal: counter,
    pendingDocuments: [...new Set(pending)],
    scenarios: {
      best: `Entrada de ${brl(entryValue)} compensada e ${installments} parcela(s) de ${brl(installmentValue)} pagas no vencimento: exposição zerada.`,
      base: `Exposição de ${brl(financedValue)} a prazo, sem garantias registradas; o resultado depende do histórico de pagamento e dos documentos apresentados.`,
      worst: `Inadimplência total do saldo: perda potencial de ${brl(financedValue)}, mais custos de cobrança, sem recuperação garantida (não há dados para estimar recuperação).`,
    },
  };
}

/** Procura score e limite do bureau (Serasa/SPC/Boa Vista) no texto extraído dos PDFs. Melhor esforço. */
export function extractBureauFromText(texts: string[]): { score: number | null; limit: number | null } {
  let score: number | null = null;
  let limit: number | null = null;
  for (const t of texts) {
    const text = String(t || "");
    if (!/serasa|spc|boa vista|score/i.test(text)) continue;
    if (score === null) {
      const cands = [
        // Serasa Concentre: "659 Risco baixo 0 500 1000" (número antes da classe de risco)
        /(?<!\d)(\d{2,4})\s+(?:risco\s+)?(?:muito\s+)?(?:baix[oí]ssimo|baixo|m[eé]dio|alto|altíssimo)\s*(?:risco)?\s+0\s+\d{3}\s+1000/i,
        /(?<!\d)(\d{2,4})\s+risco\s+(?:muito\s+)?(?:baixo|m[eé]dio|alto)/i,
        /score[^0-9]{0,40}(\d{2,4})(?!\d)/i,
      ];
      for (const re of cands) {
        const m = text.match(re);
        const v = m ? Number(m[1]) : NaN;
        if (Number.isFinite(v) && v >= 0 && v <= 1000) { score = v; break; }
      }
    }
    if (limit === null) {
      // O PDF chega em uma linha só: valor colado ao rótulo primeiro (depois ou antes dele), busca larga por último.
      const m = text.match(/limite[^\n\d]{0,40}?sugerido\s*:?\s*(?:de\s*)?R\$\s*([\d.]+,\d{2})/i)
        || text.match(/R\$\s*([\d.]+,\d{2})\s*Limite\s+(?:mensal\s+)?sugerido/i)
        || text.match(/limite[^\n]{0,60}?R\$\s*([\d.]+,\d{2})/i);
      if (m) { const v = Number(m[1].replace(/\./g, "").replace(",", ".")); if (Number.isFinite(v) && v > 0) limit = v; }
    }
  }
  return { score, limit };
}

const CNPJ_RE = /\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g;
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const parseBrDate = (d: string, m: string, y: string) => new Date(Date.UTC(Number(y.length === 2 ? "20" + y : y), Number(m) - 1, Number(d)));

/** Dados do relatório Serasa/bureau úteis para o cruzamento: CNPJ consultado e data de emissão. */
export function extractBureauDetails(texts: string[]): { cnpj: string | null; reportDate: Date | null } {
  for (const raw of texts) {
    const t = String(raw || "");
    if (!/serasa|experian|spc|boa vista/i.test(t)) continue;
    const c = t.match(/CNPJ:\s*(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/i);
    const d = t.match(/(\d{2})\/(\d{2})\/(\d{4})\s+\d{2}:\d{2}:\d{2}/);
    return { cnpj: c ? digits(c[1]) : null, reportDate: d ? parseBrDate(d[1], d[2], d[3]) : null };
  }
  return { cnpj: null, reportDate: null };
}

/** Orçamento/proposta: CNPJ do cliente (não o da concedente), data de emissão, validade declarada e entrada citada. */
export function extractBudgetDetails(texts: string[], grantorCnpj: string): { found: boolean; clientCnpj: string | null; date: Date | null; validityDays: number | null; entryHint: number | null; total: number | null } {
  for (const raw of texts) {
    const t = String(raw || "");
    if (!/or[cç]amento|orc\.?\s*n/i.test(t) || !/vl\.?\s*unit|total geral|cond\.?\s*pgto/i.test(t)) continue;
    const grantor = digits(grantorCnpj);
    const cnpjs = [...t.matchAll(CNPJ_RE)].map((m) => digits(m[0])).filter((c) => c.length === 14 && c !== grantor);
    // O CNPJ do cliente aparece após "Cliente:"/"CNPJ:" do bloco do cliente; a concedente já foi removida.
    const dm = t.match(/Data:\s*(\d{2})\/(\d{2})\/(\d{4})/);
    const vm = t.match(/(?:v[aá]lid[ao]\s+por|validade[^\d]{0,20})\s*(\d{1,3})\s*dias?/i);
    const em = t.match(/entrada\s+(?:de\s+)?R\$\s*([\d.]+(?:,\d{2})?)/i);
    const tm = t.match(/(?:Total\s+Geral|Valor\s+Total|Total\s+do\s+(?:Pedido|Or[cç]amento))\s*:?\s*(?:R\$\s*)?([\d.]+,\d{2})/i);
    const num = (x?: string) => (x ? Number(x.replace(/\./g, "").replace(",", ".")) : null);
    return { found: true, clientCnpj: cnpjs[0] || null, date: dm ? parseBrDate(dm[1], dm[2], dm[3]) : null, validityDays: vm ? Number(vm[1]) : null, entryHint: num(em?.[1]), total: num(tm?.[1]) };
  }
  return { found: false, clientCnpj: null, date: null, validityDays: null, entryHint: null, total: null };
}

/** Cruza CNPJ (orçamento x Serasa x sistema) e idade do orçamento (máx. 7 dias). */
export function crossCheckDocuments(opts: { systemCnpj: string; grantorCnpj: string; texts: string[]; now?: Date; maxBudgetAgeDays?: number }): PolicyFinding[] {
  const out: PolicyFinding[] = [];
  const now = opts.now ?? new Date();
  const maxAge = opts.maxBudgetAgeDays ?? 7;
  const sys = digits(opts.systemCnpj);
  const bureau = extractBureauDetails(opts.texts);
  const budget = extractBudgetDetails(opts.texts, opts.grantorCnpj);
  const fmt = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (sys.length === 14) {
    if (bureau.cnpj && bureau.cnpj !== sys) out.push({ code: "cnpj_serasa_diverge", text: `CNPJ do relatório Serasa (${fmt(bureau.cnpj)}) não confere com o CNPJ lançado no sistema (${fmt(sys)}).` });
    if (budget.found && budget.clientCnpj && budget.clientCnpj !== sys) out.push({ code: "cnpj_orcamento_diverge", text: `CNPJ do cliente no orçamento (${fmt(budget.clientCnpj)}) não confere com o CNPJ lançado no sistema (${fmt(sys)}).` });
    if (budget.found && !budget.clientCnpj) out.push({ code: "cnpj_orcamento_ausente", text: "Não foi possível localizar o CNPJ do cliente no orçamento." });
  }
  if (bureau.cnpj && budget.found && budget.clientCnpj && bureau.cnpj !== budget.clientCnpj) out.push({ code: "cnpj_serasa_orcamento", text: `CNPJ do Serasa (${fmt(bureau.cnpj)}) difere do CNPJ do orçamento (${fmt(budget.clientCnpj)}).` });
  if (budget.found) {
    if (!budget.date) out.push({ code: "orcamento_sem_data", text: "Data do orçamento não identificada; confirmar que foi gerado há no máximo 7 dias." });
    else {
      const days = Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - budget.date.getTime()) / 86400000);
      if (days > maxAge) out.push({ code: "orcamento_vencido", text: `Orçamento gerado há ${days} dias (máximo ${maxAge}). Solicitar novo orçamento atualizado.` });
      else if (days < 0) out.push({ code: "orcamento_data_futura", text: "Data do orçamento está no futuro; conferir o documento." });
      if (budget.validityDays !== null && days > budget.validityDays) out.push({ code: "orcamento_fora_da_validade", text: `A proposta declara validade de ${budget.validityDays} dias e já passaram ${days}.` });
    }
  }
  return out;
}

const DECISION_RE = /\*\*\s*(APROVADO COM RESSALVAS|APROVADO|EM ATENÇÃO|EM ATENCAO|REPROVADO)\s*\*\*/gi;

export function extractDecision(text: string): Decision | null {
  let last: string | null = null;
  for (const m of String(text || "").matchAll(DECISION_RE)) last = m[1].toUpperCase();
  if (!last) return null;
  return (last === "EM ATENCAO" ? "EM ATENÇÃO" : last) as Decision;
}

/** Garante que a decisão do parecer não passa do teto do motor de regras. */
export function enforceDecision(analysis: string, policy: PolicyResult): { analysis: string; decision: Decision; adjusted: boolean } {
  const found = extractDecision(analysis);
  const decision = found ?? policy.maxDecision;
  if (found && DECISION_RANK[found] >= DECISION_RANK[policy.maxDecision]) return { analysis, decision: found, adjusted: false };
  const final = found ? policy.maxDecision : policy.maxDecision;
  const reasons = [...policy.violations, ...policy.alerts].slice(0, 4).map((f) => f.text).join(" ");
  let out = analysis;
  if (found) {
    const idx = [...analysis.matchAll(DECISION_RE)].pop()!;
    out = analysis.slice(0, idx.index!) + `**${final}**` + analysis.slice((idx.index as number) + idx[0].length);
  } else {
    out = `${analysis}\n\n**${final}**`;
  }
  out += `\n\nNota do motor de regras (política ${policy.version}): a decisão foi limitada a ${final} porque a política interna não permite uma decisão mais favorável. ${reasons}${policy.counterProposal ? ` Contraproposta: ${policy.counterProposal}` : ""}`;
  return { analysis: out, decision: final, adjusted: true };
}

/** Bloco que entra no prompt para a IA respeitar o resultado do motor. */
export function policyPromptBlock(p: PolicyResult): string {
  const list = (items: PolicyFinding[]) => items.length ? items.map((i) => `- ${i.text}`).join("\n") : "- nenhum";
  return `## RESULTADO DO MOTOR DE REGRAS (calculado pelo sistema; você não pode contrariar)
- Política: ${p.version}
- Teto de decisão permitido: ${p.maxDecision} (a decisão final não pode ser mais favorável que isto)
- Classe de risco: ${p.riskClass} (score usado: ${p.scoreUsed.value ?? "n/d"} - fonte ${p.scoreUsed.source})
- Valor a prazo: ${brl(p.financedValue)} em ${p.installments} parcela(s) de ${brl(p.installmentValue)}; entrada ${brl(p.entryValue)}
- Limite sugerido pelo bureau: ${p.bureauLimit ? brl(p.bureauLimit) : "não identificado"}
Violações:
${list(p.violations)}
Alertas:
${list(p.alerts)}
${p.counterProposal ? `Contraproposta permitida: ${p.counterProposal}\n` : ""}${p.pendingDocuments.length ? `Documentos a solicitar: ${p.pendingDocuments.join("; ")}` : ""}`;
}
