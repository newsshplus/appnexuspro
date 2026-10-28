import { describe, expect, it } from "vitest";
import { scoreCart } from "./cartScore";

const now = new Date("2026-10-28T12:00:00Z");
const base = { total_value: 3000, updated_at: "2026-10-28T02:00:00Z", is_returning: true, phone: "11999998888", customer_email: "a@b.com", checkout_step: "payment" };

describe("scoreCart", () => {
  it("carrinho caro, recente, recorrente e com WhatsApp é quente", () => {
    const r = scoreCart(base, now);
    expect(r.label).toBe("quente");
    expect(r.score).toBeGreaterThan(80);
  });
  it("carrinho antigo e barato é frio", () => {
    const r = scoreCart({ ...base, total_value: 80, updated_at: "2026-10-10T00:00:00Z", is_returning: false, phone: null, checkout_step: null }, now);
    expect(r.label).toBe("frio");
  });
  it("já contatado recentemente reduz a nota", () => {
    expect(scoreCart(base, now, 5).score).toBeLessThan(scoreCart(base, now).score * 0.5);
  });
  it("não passa de 100 nem fica negativa", () => {
    expect(scoreCart({ ...base, total_value: 1e9, coupon_code: "X" }, now).score).toBeLessThanOrEqual(100);
    expect(scoreCart({ ...base, total_value: 0, updated_at: null }, now).score).toBeGreaterThanOrEqual(0);
  });
});
