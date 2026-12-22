import { DEFAULT_POLICY_CONFIG, classifyRisk, evaluateCreditPolicy, type PolicyConfig, type PolicyResult, type RiskClass } from "../../../supabase/functions/_shared/credit-policy";
import { dayOf } from "../../../supabase/functions/_shared/recovery";
import { VALID_DAYS, creditLimits, verdictFactor, type Analysis, type CreditSale } from "./creditLimit";

export interface IdeaInput { company: string; isCnpj: boolean; active: boolean; openedAt: string | null; capital: number | null; systemScore: number; sales: CreditSale[]; analysis: Analysis | null; late: boolean; firstLimit?: number }
export interface CreditIdea {
  /** Quanto pode ficar em aberto a prazo. Zero = vender à vista. */
  limit: number; order: number; entryPct: number; entry: number; installments: number; parcel: number;
  risk: RiskClass; source: "historico" | "primeira"; provisional: boolean; blocks: string[]; why: string[]; raise: string[]; policy: PolicyResult | null; buys: number; bought: number;
}

const ENTRY: Record<RiskClass, number> = { "muito baixo": 10, baixo: 20, moderado: 30, elevado: 50, "muito elevado": 50, indeterminado: 50 };
const SHARE: Record<RiskClass, number> = { "muito baixo": 1, baixo: 0.8, moderado: 0.6, elevado: 0.4, "muito elevado": 0, indeterminado: 0 };
const TIMES: Record<RiskClass, number> = { "muito baixo": 3, baixo: 3, moderado: 2, elevado: 1, "muito elevado": 1, indeterminado: 1 };
const down = (n: number) => Math.floor(n / 100) * 100;

/**
 * Ideia de crédito para uma empresa consultada: quanto liberar, com que entrada e em quantas parcelas.
 * Quem já compra segue o limite pelo histórico (creditLimits). Quem é novo parte de um teto de primeira compra, reduzido pelo risco.
 * Sem Serasa válido o risco nunca é melhor que moderado: o score do sistema só olha o cadastro. O resultado passa pelas regras da política.
 */
export function creditIdea(i: IdeaInput, cfg: PolicyConfig = DEFAULT_POLICY_CONFIG, now = new Date()): CreditIdea {
  const today = dayOf(now.toISOString()), a = i.analysis, p = a?.snapshot?.policy, fresh = !!a && today - dayOf(a.created_at) <= VALID_DAYS;
  const bureauScore = fresh && p?.bureauScore != null ? Number(p.bureauScore) : null, bureauLimit = Number(p?.bureauLimit) || null, provisional = bureauScore === null;
  let risk = classifyRisk(bureauScore ?? i.systemScore, cfg); if (provisional && (risk === "muito baixo" || risk === "baixo")) risk = "moderado";
  const rows = i.sales.map((s) => ({ ...s, key: "x", name: i.company })), row = creditLimits(rows, a ? [{ ...a, company_name: i.company }] : [], {}, String, now)[0];
  const bought = i.sales.reduce((n, s) => n + s.value, 0), buys = new Set(i.sales.map((s) => s.date.slice(0, 10))).size, opened = i.openedAt ? Date.parse(i.openedAt) : NaN, years = Number.isNaN(opened) ? null : (now.getTime() - opened) / (365.25 * 864e5);
  const blocks: string[] = [], start: string[] = [`teto de primeira compra a prazo, com risco ${risk}`]; let base = (i.firstLimit || cfg.maxValueThreeInstallments) * SHARE[risk];
  if (years === null || years < 1) { base *= 0.5; start.push(years === null ? "metade porque a data de abertura não foi encontrada" : "metade porque tem menos de 1 ano"); }
  const f = verdictFactor(a); if (f < 1) { base *= f; start.push(`última análise: ${String(a!.verdict).replace(/_/g, " ")}`); }
  if (bureauLimit && base > bureauLimit) { base = bureauLimit; start.push("limite do bureau"); }
  // Quem já compra nunca recebe menos do que uma empresa desconhecida com o mesmo risco.
  const byHistory = !!row && row.limit >= base, why = byHistory ? [...row.why] : start; let limit = byHistory ? row.limit : base;
  if (row && !byHistory) why.push(`pelo histórico seriam ${row.limit.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}`);
  if (i.capital && limit > i.capital) { limit = i.capital; why.push("não passa do capital social"); }
  if (!i.isCnpj) blocks.push("Pessoa física não compra a prazo.");
  if (i.isCnpj && !i.active) blocks.push("A empresa não está com situação ATIVA na Receita.");
  if (i.late) blocks.push("Marcada como quem já atrasou.");
  if ((p?.violations || []).some((v: any) => v?.code === "restricoes")) blocks.push("A última análise encontrou restrições (protesto, PEFIN/REFIN, cheque ou ação).");
  if (verdictFactor(a) === 0) blocks.push("A última análise de crédito reprovou.");
  if (risk === "muito elevado" || risk === "indeterminado") blocks.push(`Risco ${risk} pelo score.`);
  const entryPct = Math.max(ENTRY[risk], risk === "moderado" ? cfg.minEntryPctModerate : 0, 1) + (row ? 0 : 10);
  if (blocks.length) limit = 0;
  let order = down(limit / (1 - Math.min(entryPct, 90) / 100));
  if (limit > 0 && order <= cfg.minFaturamento) { blocks.push("O valor seguro ficou abaixo do mínimo da política para faturar."); limit = 0; order = 0; }
  const entry = Math.ceil(order * entryPct) / 100, left = order - entry, installments = Math.min(TIMES[risk], 3);
  const policy = order ? evaluateCreditPolicy({ documentType: "cnpj", amount: order, entryPct, installments, systemScore: i.systemScore, bureauScore, bureauLimit, openedAt: i.openedAt, capital: i.capital }, cfg, now) : null;
  const raise: string[] = [];
  if (i.isCnpj && i.active && !i.late) {
    if (provisional) raise.push("Anexar o relatório Serasa ou SPC atualizado e analisar com IA.");
    if (!row) raise.push("Completar 3 compras no ano e 6 meses de histórico, pagando em dia: aí o limite passa a seguir o que a empresa compra.");
    else if (row.falling) raise.push("Voltar ao ritmo de compra: o limite caiu porque está comprando menos.");
    if (p?.riskClass && verdictFactor(a) < 1) raise.push("Resolver os pontos da última análise e refazer.");
  }
  return { limit: down(limit), order, entryPct, entry, installments, parcel: installments ? left / installments : 0, risk, source: byHistory ? "historico" : "primeira", provisional, blocks, why, raise, policy, buys, bought };
}

export type OrderFit = { kind: "vista" } | { kind: "ok"; entryPct: number; entry: number } | { kind: "entrada"; entryPct: number; entry: number };
/** Encaixa um pedido na ideia: qual entrada deixa o saldo a prazo dentro do limite. */
export function fitOrder(idea: CreditIdea, amount: number, cfg: PolicyConfig = DEFAULT_POLICY_CONFIG): OrderFit | null {
  if (!(amount > 0)) return null;
  if (!idea.limit || amount <= cfg.minFaturamento) return { kind: "vista" };
  const need = Math.ceil((1 - idea.limit / amount) * 100), pct = Math.max(idea.entryPct, need);
  return { kind: need > idea.entryPct ? "entrada" : "ok", entryPct: pct, entry: (amount * pct) / 100 };
}
