import { describe, expect, it } from "vitest";
import { isCountableSale, saleValue } from "./salesRules";

describe("salesRules", () => {
  it("só conta Faturada (ou sem status)", () => {
    expect(isCountableSale({ status: "Faturada" })).toBe(true);
    expect(isCountableSale({ status: "faturada " })).toBe(true);
    expect(isCountableSale({})).toBe(true);
    for (const s of ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc.", "Pendente", "Devolução"]) {
      expect(isCountableSale({ status: s })).toBe(false);
    }
  });
  it("exclui categoria Interna", () => {
    expect(isCountableSale({ status: "Faturada", categoria: "Interna" })).toBe(false);
    expect(isCountableSale({ status: "Faturada", categoria: "Externa" })).toBe(true);
  });
  it("valor sem frete com fallback para o total", () => {
    expect(saleValue({ valor_sem_frete: 90, valor_total: 100 })).toBe(90);
    expect(saleValue({ valor_sem_frete: 0, valor_total: 100 })).toBe(100);
    expect(saleValue({})).toBe(0);
  });
});
