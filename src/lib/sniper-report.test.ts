import { describe, expect, it } from "vitest";
import { condenseSniperReport, isSniperReport } from "../../supabase/functions/_shared/sniper-report";

const SAMPLE = `================================================
EMPRESA EXEMPLO LTDA
CNPJ 00.000.000/0001-00 · ATIVA
================================================

DADOS DA EMPRESA
----------------
Razão social: EMPRESA EXEMPLO LTDA
Capital social: R$ 1.700.000,00

QUADRO SOCIETÁRIO
-----------------
• MARIA TESTE · Sócio
    CPF: 493.185.439-72
    Faixa etária: 61 a 70 anos
    Nascimento: 10/05/1965
    Nome da mãe: FULANA TESTE

VÍNCULOS NA RAIS · 2 DE 2 VÍNCULOS
----------------------------------
Ano: 2025 | Nome: JOAO | CPF: 111.222.333-44 | Empresa: EMPRESA EXEMPLO LTDA | Situação: Ativo | Salário: R$ 2.000,00
Ano: 2025 | Nome: ANA | CPF: 555.666.777-88 | Empresa: EMPRESA EXEMPLO LTDA | Desligamento: 02/07/2025 | Situação: Desligado | Salário: R$ 3.000,00

SniperBuscas · documento de uso restrito (LGPD).`;

describe("condenseSniperReport", () => {
  it("mantém dados da empresa e estatísticas, e remove dados pessoais individuais", () => {
    expect(isSniperReport(SAMPLE)).toBe(true);
    const out = condenseSniperReport(SAMPLE);
    expect(out).toContain("Capital social: R$ 1.700.000,00");
    expect(out).toContain("***.185.439-**");
    expect(out).toContain("1 ativo(s)");
    expect(out).toContain("1 desligamento(s)");
    expect(out).not.toContain("111.222.333-44");
    expect(out).not.toContain("FULANA");
    expect(out).not.toContain("10/05/1965");
  });
  it("não altera textos de outros documentos", () => {
    expect(condenseSniperReport("Relatório Serasa score 488")).toBe("Relatório Serasa score 488");
  });
});
