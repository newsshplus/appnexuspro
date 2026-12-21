import { describe, expect, it } from "vitest";
import { repurchaseHint } from "./repurchase";

const l = (order: string, date: string, name = "Fita", sku = "F1") => ({ order, date, name, sku, qty: 1 });

describe("recompra sugerida", () => {
  it("calcula o ritmo e avisa quando é a hora", () => {
    const h = repurchaseHint([l("1", "2026-01-01"), l("2", "2026-02-01"), l("3", "2026-03-01")], new Date("2026-04-01"))!;
    expect(h.orders).toBe(3);
    expect(h.avgIntervalDays).toBe(30);
    expect(h.due).toBe(true);
  });
  it("não avisa cedo demais e cliente de 1 pedido não tem ritmo", () => {
    expect(repurchaseHint([l("1", "2026-01-01"), l("2", "2026-02-01")], new Date("2026-02-05"))!.due).toBe(false);
    const one = repurchaseHint([l("1", "2026-01-01")], new Date("2026-06-01"))!;
    expect(one.avgIntervalDays).toBeNull();
    expect(one.due).toBe(false);
  });
  it("lista os produtos mais recorrentes", () => {
    const h = repurchaseHint([l("1", "2026-01-01", "Fita", "F1"), l("2", "2026-02-01", "Fita", "F1"), l("2", "2026-02-01", "Cola", "C1")], new Date("2026-03-01"))!;
    expect(h.items[0]).toMatchObject({ name: "Fita", times: 2 });
  });
});
