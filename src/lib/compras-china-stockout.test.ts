import { describe, expect, it } from "vitest";
import { computeStockoutRisks, parseBrDate } from "./compras-china-stockout";

const now = new Date(2026, 11, 1);
const base = { nome: "Produto", fornecedor: "F1", quote: "Q1", qtyComing: 100 };

describe("alerta de falta antes do navio chegar", () => {
  it("lê datas dd/mm/aaaa", () => {
    expect(parseBrDate("05/03/2027")?.getFullYear()).toBe(2027);
    expect(parseBrDate("")).toBeNull();
  });
  it("avisa quando o estoque acaba antes da chegada (com folga)", () => {
    const r = computeStockoutRisks([{ ...base, sku: "A", previsao: "01/02/2027", stock: 30, qty90: 90 }], { now, bufferDays: 10 });
    expect(r).toHaveLength(1);
    expect(r[0].kind).toBe("falta_antes");
    expect(r[0].gapDays).toBeGreaterThan(0);
  });
  it("não avisa quando o estoque cobre até a chegada", () => {
    const r = computeStockoutRisks([{ ...base, sku: "A", previsao: "15/12/2026", stock: 500, qty90: 90 }], { now, bufferDays: 10 });
    expect(r).toHaveLength(0);
  });
  it("sem estoque vira alerta alto; mercadoria que já chegou é ignorada; sem giro é ignorado", () => {
    expect(computeStockoutRisks([{ ...base, sku: "B", previsao: "01/01/2027", stock: 0, qty90: 30 }], { now })[0].severity).toBe("alta");
    expect(computeStockoutRisks([{ ...base, sku: "C", previsao: "01/01/2027", chegadaGalpao: "02/01/2027", stock: 0, qty90: 30 }], { now })).toHaveLength(0);
    expect(computeStockoutRisks([{ ...base, sku: "D", previsao: "01/01/2027", stock: 0, qty90: 0 }], { now })).toHaveLength(0);
  });
});
