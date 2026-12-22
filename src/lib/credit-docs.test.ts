import { describe, expect, it } from "vitest";
import { budgetTerms, docTextFromVision, readCreditDocs, restrictionHints } from "../../supabase/functions/_shared/credit-docs";

const now = new Date("2026-12-17T12:00:00Z"), cnpj = "46890130000148";
const serasa = "Serasa Score Empresas 659 Risco baixo 0 500 1000 CNPJ: 46.890.130/0001-48 | DVA AUTO 17/12/2026 08:56:56 R$ 36.250,00 Limite mensal sugerido Protestos nada consta Pefin 0 ocorrências R$ 0,00";
const orc = "ORÇAMENTO CNPJ: 15.718.511/0001-10 Orc. nº: 12057 Data: 15/12/2026 Cliente: DVA CNPJ: 46.890.130/0001-48 Vl. Unit. Cond. Pgto: 30/60/90 DDL entrada de R$ 4.000,00 Total Geral: 13.576,14";
const base = { systemCnpj: cnpj, grantorCnpj: "15718511000110", now };

describe("documentos do crédito", () => {
  it("lê Serasa e orçamento juntos", () => {
    const d = readCreditDocs({ ...base, texts: [serasa, orc], amount: 13576.14 });
    expect(d).toMatchObject({ bureauScore: 659, bureauLimit: 36250, installments: 3, restrictionHints: [], docChecks: [], found: { bureau: true, budget: true, qsa: false } });
    expect(d.budget).toMatchObject({ total: 13576.14, entryHint: 4000 }); expect(d.docAlerts.map((a) => a.code)).toEqual(["restricao_nao_informada"]);
  });
  it("valor digitado vale mais e fica registrado; pedido diferente do orçamento avisa", () => {
    const d = readCreditDocs({ ...base, texts: [serasa, orc], amount: 9000, confirmed: { score: 640, restrictions: false } });
    expect(d.bureauScore).toBe(640); expect(d.docAlerts.map((a) => a.code)).toEqual(["score_digitado", "valor_difere_orcamento"]);
  });
  it("restrição com quantidade pede conferência e não reprova sozinha", () => {
    const t = "Relatório Serasa Protestos 2 ocorrências R$ 1.500,00 Refin nada consta Cheques sem fundo 0 registros";
    expect(restrictionHints([t])).toEqual(["protesto"]); const d = readCreditDocs({ ...base, texts: [t] }); expect(d.restrictions).toBeNull(); expect(d.docChecks[0].code).toBe("restricao_a_conferir");
    expect(restrictionHints(["Contrato sem relação: protestos 3 ocorrências"])).toEqual([]);
  });
  it("condição de pagamento", () => {
    expect(budgetTerms(["Orçamento 10 Condição de pagamento: 28/56 dias, 30% de entrada"])).toEqual({ installments: 2, entryPct: 30 });
    expect(budgetTerms(["Orçamento Cond. Pgto: 3x boleto Data 15/12/2026"]).installments).toBe(3);
    expect(budgetTerms(["Orçamento Cond. Pgto: à vista Data: 15/12/2026"]).installments).toBeNull();
  });
  it("aponta sócio ausente no QSA", () => {
    const d = readCreditDocs({ ...base, texts: ["Quadro de Sócios e Administradores JOSÉ DA SILVA"], partners: ["JOSE DA SILVA", "MARIA SOUZA"] });
    expect(d.docAlerts[0].text).toContain("MARIA SOUZA"); expect(d.docAlerts[0].text).not.toContain("JOSE");
  });
  it("leitura da IA passa pelas mesmas regras", () => {
    const b = docTextFromVision({ tipo: "bureau", cnpj: "46.890.130/0001-48", data: "17/12/2026", score: "488", limite_sugerido: "R$ 25.000,00", restricoes: [{ tipo: "protesto", quantidade: 2 }, { tipo: "pefin", quantidade: 0 }] });
    const o = docTextFromVision({ tipo: "orcamento", cnpj: "46.890.130/0001-48", data: "15/12/2026", total: 13576.14, entrada_percentual: 30, condicao_pagamento: "30/60/90" });
    const d = readCreditDocs({ ...base, texts: [b, o] });
    expect(d).toMatchObject({ bureauScore: 488, bureauLimit: 25000, restrictionHints: ["protesto"], installments: 3, entryPct: 30 }); expect(d.budget.total).toBe(13576.14); expect(docTextFromVision({ tipo: "outro" })).toBe(""); expect(docTextFromVision(null)).toBe("");
  });
});
