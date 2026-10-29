import { describe, it, expect } from "vitest";
import { isCountableSale, isReturnSale, saleValue, statusClass } from "./salesRules";

describe("regra única de faturamento", () => {
  it("só Faturada conta; vazio = Faturada", () => {
    expect(isCountableSale({ status: "Faturada" })).toBe(true);
    expect(isCountableSale({ status: "" })).toBe(true);
    for (const s of ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc.", "Calculada"]) expect(isCountableSale({ status: s })).toBe(false);
  });
  it("Interna nunca conta", () => {
    expect(isCountableSale({ status: "Faturada", categoria: "Interna" })).toBe(false);
    expect(isCountableSale({ status: "Faturada", categoria: "ínterna" })).toBe(false);
  });
  it("devoluções", () => {
    expect(isReturnSale({ status: "Dev. Parc." })).toBe(true);
    expect(statusClass({ status: "Cancelada" })).toBe("cancelada");
  });
  it("valor é sem frete, sem fallback para total", () => {
    expect(saleValue({ valor_sem_frete: 90, valor_total: 100 })).toBe(90);
    expect(saleValue({ valor_sem_frete: null, valor_total: 100 })).toBe(0);
  });
  it("prefere as colunas geradas do banco", () => {
    expect(isCountableSale({ status: "Cancelada", is_faturavel: true })).toBe(true);
    expect(saleValue({ valor_sem_frete: 5, valor_faturavel: 7 })).toBe(7);
  });
});
