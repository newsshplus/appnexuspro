import { describe, expect, it } from "vitest";
import { evaluateCreditPolicy } from "./credit-policy-engine";

describe("evaluateCreditPolicy", () => {
  it("blocks a CNPJ invoice below the R$ 5,000 floor", () => {
    const result = evaluateCreditPolicy({
      documentType: "cnpj", requestedAmount: 4376.25, entryAmount: 1312.88,
      requestedTermsDays: [30, 60, 90], bureauDocumentPresent: true,
      serasaLimit: 25000, serasaScore: 488, internalScore: 780,
    });
    expect(result.decision).toBe("REPROVADO");
    expect(result.blockers[0]).toContain("R$ 5.000,00");
    expect(result.exposure.financedAmount).toBeCloseTo(3063.37, 2);
  });

  it("sends a request above the Serasa limit to reinforced review, even with 50% entry", () => {
    const result = evaluateCreditPolicy({
      documentType: "cnpj", requestedAmount: 11479.67, entryAmount: 5739.84,
      requestedTermsDays: [30, 60, 90], bureauDocumentPresent: true,
      serasaLimit: 835, serasaScore: 279, internalScore: 580,
    });
    expect(result.decision).toBe("EM ATENÇÃO");
    expect(result.blockers).toHaveLength(0);
    expect(result.warnings.some((warning) => warning.includes("supera o limite"))).toBe(true);
    expect(result.exposure.financedAmount).toBeCloseTo(5739.83, 2);
  });

  it("requires a current bureau PDF and an entry for CNPJ invoicing", () => {
    const result = evaluateCreditPolicy({
      documentType: "cnpj", requestedAmount: 8000, entryAmount: 0,
      requestedTermsDays: [30, 60], bureauDocumentPresent: false,
    });
    expect(result.decision).toBe("REPROVADO");
    expect(result.blockers.some((item) => item.includes("entrada"))).toBe(true);
    expect(result.requiredActions.some((item) => item.includes("Serasa"))).toBe(true);
  });

  it("does not grant final approval automatically", () => {
    const result = evaluateCreditPolicy({
      documentType: "cnpj", requestedAmount: 8000, entryAmount: 1000,
      requestedTermsDays: [30, 60], bureauDocumentPresent: true,
      bureauDocumentCurrent: true, identityMatch: true,
    });
    expect(result.decision).toBe("EM ATENÇÃO");
  });

  it("blocks CPF invoicing and overlong terms", () => {
    const result = evaluateCreditPolicy({
      documentType: "cpf", requestedAmount: 12000, entryAmount: 2000,
      requestedTermsDays: [30, 60, 90, 120], bureauDocumentPresent: true,
    });
    expect(result.decision).toBe("REPROVADO");
    expect(result.blockers.some((item) => item.includes("pessoa física"))).toBe(true);
  });
});
