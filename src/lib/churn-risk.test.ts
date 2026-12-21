import { describe, expect, it } from "vitest";
import { computeChurnRisk, type PurchaseRow } from "./churn-risk";

const row = (date: string, order: string, value = 100): PurchaseRow => ({ key: "a", name: "Ana", phone: "47", email: "", date, value, order });

describe("clientes em risco", () => {
  it("avisa quando passou do ritmo normal", () => {
    const rows = [row("2026-01-01", "1"), row("2026-02-01", "2"), row("2026-03-01", "3")];
    const r = computeChurnRisk(rows, { now: new Date("2026-06-01") });
    expect(r).toHaveLength(1);
    expect(r[0].avgIntervalDays).toBe(30);
    expect(r[0].total).toBe(300);
  });
  it("não avisa quem comprou recentemente nem quem tem poucos pedidos", () => {
    const rows = [row("2026-01-01", "1"), row("2026-02-01", "2"), row("2026-03-01", "3")];
    expect(computeChurnRisk(rows, { now: new Date("2026-03-20") })).toHaveLength(0);
    expect(computeChurnRisk(rows.slice(0, 2), { now: new Date("2026-09-01") })).toHaveLength(0);
  });
  it("junta linhas do mesmo pedido", () => {
    const rows = [row("2026-01-01", "1"), row("2026-01-01", "1"), row("2026-02-01", "2"), row("2026-03-01", "3")];
    expect(computeChurnRisk(rows, { now: new Date("2026-06-01") })[0].orders).toBe(3);
  });
});
