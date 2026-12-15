import { describe, expect, it } from "vitest";
import { scoreQualification, cnpjStatus, QUALIFICATION_MAX } from "../../supabase/functions/_shared/crm-qualification";
import { extractCnpj, isValidCnpj } from "../../supabase/functions/_shared/cnpj";

const now = new Date("2026-12-15T00:00:00Z");
const base = { phone: "47 99999-1234", email: "a@b.com", company: "HF Multiferramentas" };

describe("score de qualificação do CRM", () => {
  it("pesos somam 100", () => expect(QUALIFICATION_MAX).toBe(100));
  it("sem CNPJ só pontua contato e empresa", () => expect(scoreQualification(base, now)).toBe(40));
  it("empresa ativa, antiga, porte e capital chega a 100", () => {
    expect(scoreQualification({ ...base, cnpj: "15718511000110", cnpj_situacao: "ATIVA", cnpj_abertura: "2012-01-01", cnpj_porte: "DEMAIS", cnpj_capital: 1000 }, now)).toBe(100);
  });
  it("baixada ou inapta perde pontos", () => {
    expect(scoreQualification({ ...base, cnpj: "15718511000110", cnpj_situacao: "BAIXADA" }, now)).toBe(30);
    expect(cnpjStatus({ cnpj: "1", cnpj_situacao: "INAPTA" })).toBe("irregular");
  });
  it("empresa recente pontua menos que antiga", () => {
    const f = (ab: string) => scoreQualification({ ...base, cnpj: "x", cnpj_situacao: "ATIVA", cnpj_abertura: ab }, now);
    expect(f("2012-01-01")).toBeGreaterThan(f("2026-06-01"));
  });
  it("valida e extrai CNPJ", () => {
    expect(isValidCnpj("15.718.511/0001-10")).toBe(true);
    expect(isValidCnpj("15.718.511/0001-11")).toBe(false);
    expect(extractCnpj("CNPJ 15.718.511/0001-10 Joinville")).toBe("15718511000110");
  });
});
