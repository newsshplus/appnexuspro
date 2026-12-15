// Score de qualificação (0-100) de um cliente/lead B2B do CRM, com sinais da Receita Federal (CNPJ).
// Função pura: usada pela Edge Function crm-cnpj-enrich e pelos testes.

export interface QualificationInput {
  phone?: string | null;
  email?: string | null;
  company?: string | null;
  cnpj?: string | null;
  cnpj_situacao?: string | null;
  cnpj_abertura?: string | null; // AAAA-MM-DD
  cnpj_porte?: string | null;
  cnpj_capital?: number | null;
}

export const QUALIFICATION_WEIGHTS = {
  phone: 15, email: 15, company: 10, cnpj: 10, ativa: 20, idade: 15, porte: 10, capital: 5,
} as const;
export const QUALIFICATION_MAX = Object.values(QUALIFICATION_WEIGHTS).reduce((a, b) => a + b, 0); // 100

const IRREGULAR = /BAIXAD|INAPT|SUSPENS|NULA/i;

export type CnpjStatus = "sem_cnpj" | "nao_consultado" | "ativa" | "irregular" | "outra";

export function cnpjStatus(c: QualificationInput): CnpjStatus {
  if (!c.cnpj) return "sem_cnpj";
  const s = String(c.cnpj_situacao || "").trim();
  if (!s) return "nao_consultado";
  if (IRREGULAR.test(s)) return "irregular";
  return s.toUpperCase() === "ATIVA" ? "ativa" : "outra";
}

export function companyAgeYears(abertura: string | null | undefined, now = new Date()): number | null {
  if (!abertura) return null;
  const t = Date.parse(abertura);
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / (365.25 * 24 * 3600 * 1000);
}

export function scoreQualification(c: QualificationInput, now = new Date()): number {
  const W = QUALIFICATION_WEIGHTS;
  let pts = 0;
  if (String(c.phone || "").replace(/\D/g, "").length >= 8) pts += W.phone;
  if (/.+@.+\..+/.test(String(c.email || ""))) pts += W.email;
  if (String(c.company || "").trim().length >= 3) pts += W.company;
  const st = cnpjStatus(c);
  if (c.cnpj) pts += W.cnpj;
  if (st === "ativa") {
    pts += W.ativa;
    const age = companyAgeYears(c.cnpj_abertura, now);
    if (age != null) pts += age >= 3 ? W.idade : age >= 1 ? Math.round(W.idade / 2) : 0;
    if (/MICRO|PEQUENO|DEMAIS|MEDIO|MÉDIO|GRANDE|MEI/i.test(String(c.cnpj_porte || ""))) pts += W.porte;
    if ((c.cnpj_capital ?? 0) > 0) pts += W.capital;
  } else if (st === "irregular") {
    pts -= 20; // empresa baixada/inapta/suspensa: risco comercial
  }
  return Math.max(0, Math.min(100, pts));
}
