import { describe, expect, it } from "vitest";
import { cartValue, magentoTime, sameCart } from "../../supabase/functions/_shared/cart-value";

describe("valor e data do carrinho do Magento", () => {
  it("soma os itens quando o Magento não manda o total", () => {
    expect(cartValue({ items: [{ price: 100.1, qty: 2 }, { price: "50", qty: 1 }, { price: 0, qty: 3 }] })).toBe(250.2);
    expect(cartValue({ grand_total: 90, items: [{ price: 100, qty: 1 }] })).toBe(90);
    expect(cartValue({})).toBe(0);
  });
  it("lê a data do Magento como UTC", () => {
    expect(magentoTime("2026-12-23 10:00:00")).toBe(Date.parse("2026-12-23T10:00:00Z"));
    expect(magentoTime("2026-12-23T10:00:00+00:00")).toBe(Date.parse("2026-12-23T10:00:00Z"));
  });
  it("só regrava quando valor, itens ou data mudam", () => {
    const old = { total_value: 250.2, items_count: 3, updated_at: "2026-12-23T10:00:00+00:00" }, fresh = { total_value: 250.2, items_count: 3, updated_at: "2026-12-23 10:00:00" };
    expect(sameCart(old, fresh)).toBe(true);
    expect(sameCart({ ...old, total_value: null }, fresh)).toBe(false);
    expect(sameCart({ ...old, updated_at: "2026-12-23T14:40:00+00:00" }, fresh)).toBe(false);
    expect(sameCart(old, { ...fresh, items_count: 4 })).toBe(false);
    expect(sameCart(null, fresh)).toBe(false);
  });
});
