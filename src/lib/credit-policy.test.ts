import { describe, expect, it } from "vitest";
import { crossCheckDocuments, enforceDecision, evaluateCreditPolicy, extractBureauFromText, extractDecision } from "../../supabase/functions/_shared/credit-policy";

const now = new Date("2026-12-15T00:00:00Z");

describe("motor de regras de crédito", () => {
  it("caso 1 (Michelotto): abaixo do piso de R$ 5.000 não fatura, apesar do score e do capital", () => {
    const r = evaluateCreditPolicy({ documentType: "cnpj", amount: 4376.25, entryPct: 30, installments: 3, bureauScore: 488, bureauLimit: 25000, systemScore: 600, openedAt: "2020-07-22", capital: 6647034, hasRestrictions: false }, undefined, now);
    expect(r.maxDecision).toBe("REPROVADO");
    expect(r.violations.map((v) => v.code)).toContain("abaixo_do_piso");
    expect(r.counterProposal).toMatch(/à vista|cartão/);
    expect(r.riskClass).toBe("moderado");
    expect(r.alerts.map((a) => a.code)).toContain("capital_nao_e_caixa");
  });

  it("caso 2 (Retífica): valor a prazo muito acima do limite do bureau exige análise reforçada, não aprovação", () => {
    const r = evaluateCreditPolicy({ documentType: "cnpj", amount: 11479.67, entryPct: 50, installments: 3, bureauScore: 279, bureauLimit: 835, openedAt: "2023-06-21", capital: 20000 }, undefined, now);
    expect(r.financedValue).toBeCloseTo(5739.84, 1);
    expect(r.maxDecision).toBe("EM ATENÇÃO");
    expect(r.riskClass).toBe("muito elevado");
    expect(r.alerts.map((a) => a.code)).toContain("acima_do_limite_bureau");
  });

  it("entrada alta não aprova sozinha um risco muito elevado", () => {
    const r = evaluateCreditPolicy({ documentType: "cnpj", amount: 30000, entryPct: 90, installments: 2, bureauScore: 250, bureauLimit: 1000 }, undefined, now);
    expect(r.maxDecision).not.toBe("APROVADO");
  });

  it("pessoa física a prazo é reprovada", () => {
    expect(evaluateCreditPolicy({ documentType: "cpf", amount: 9000, entryPct: 30, installments: 2, bureauScore: 800 }, undefined, now).maxDecision).toBe("REPROVADO");
  });

  it("cliente bom dentro da política pode ser aprovado", () => {
    const r = evaluateCreditPolicy({ documentType: "cnpj", amount: 8000, entryPct: 40, installments: 3, bureauScore: 780, bureauLimit: 50000, openedAt: "2015-01-01" }, undefined, now);
    expect(r.maxDecision).toBe("APROVADO");
  });

  it("limita a decisão da IA ao teto", () => {
    const r = evaluateCreditPolicy({ documentType: "cnpj", amount: 4376.25, entryPct: 30, installments: 3, bureauScore: 488 }, undefined, now);
    const out = enforceDecision("Texto\n\n**APROVADO**", r);
    expect(out.adjusted).toBe(true);
    expect(extractDecision(out.analysis)).toBe("REPROVADO");
    expect(enforceDecision("x\n\n**REPROVADO**", r).adjusted).toBe(false);
  });

  it("extrai score e limite do texto do bureau", () => {
    expect(extractBureauFromText(["Arquivo: Serasa.pdf\nScore Serasa 488 de 1000\nLimite de crédito sugerido R$ 25.000,00"])).toEqual({ score: 488, limit: 25000 });
  });
});

describe("exceções autorizadas", () => {
  it("exceção do piso vira alerta com o nome de quem autorizou; pessoa física nunca é liberada", () => {
    const base = { documentType: "cnpj", amount: 4376.25, entryPct: 30, installments: 3, bureauScore: 488 };
    const r = evaluateCreditPolicy({ ...base, exceptions: [{ code: "abaixo_do_piso", by: "Diretor", reason: "cliente antigo" }] }, undefined, now);
    expect(r.maxDecision).toBe("APROVADO");
    expect(r.alerts.some((a) => a.text.includes("Diretor"))).toBe(true);
    const pf = evaluateCreditPolicy({ documentType: "cpf", amount: 9000, entryPct: 30, installments: 3, bureauScore: 488, exceptions: [{ code: "pessoa_fisica", by: "x", reason: "y" }] }, undefined, now);
    expect(pf.maxDecision).toBe("REPROVADO");
  });
});

describe("Serasa Concentre e cruzamento de documentos", () => {
  const serasa = "Serasa Score Empresas\n659 Risco baixo\n0 500 1000\nCNPJ: 46.890.130/0001-48 | DVA AUTO IMPORT LTDA\n17/12/2026 08:56:56\nR$ 36.250,00\nLimite mensal sugerido";
  const orc = "ORÇAMENTO HF CNPJ: 15.718.511/0001-10 Orc. nº: 12057 Data: 15/12/2026 Cliente: DVA CNPJ: 46.890.130/0001-48 Vl. Unit. Total Geral: 13.576,14 Proposta válida por 3 dias.";
  it("acha score e limite no layout do Serasa Concentre", () => {
    expect(extractBureauFromText([serasa])).toEqual({ score: 659, limit: 36250 });
  });
  it("não aponta divergência quando CNPJs batem e o orçamento tem até 7 dias", () => {
    expect(crossCheckDocuments({ systemCnpj: "46890130000148", grantorCnpj: "15718511000110", texts: [serasa, orc], now: new Date("2026-12-17T12:00:00Z") })).toEqual([]);
  });
  it("aponta CNPJ divergente e orçamento vencido", () => {
    const codes = crossCheckDocuments({ systemCnpj: "11222333000181", grantorCnpj: "15718511000110", texts: [serasa, orc], now: new Date("2026-12-30T12:00:00Z") }).map((f) => f.code);
    expect(codes).toEqual(expect.arrayContaining(["cnpj_serasa_diverge", "cnpj_orcamento_diverge", "orcamento_vencido"]));
  });
});
