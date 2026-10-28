import { describe, expect, it } from "vitest";
import { conversionByBucket, discountPct } from "./discounts";

const o = (sub: number, disc: number, status: string) => ({ seller_id: "s", seller_name: "S", subtotal: sub, discount_value: disc, total_value: sub, status, items: [] });

describe("discounts", () => {
  it("calcula % sobre o valor antes do desconto", () => {
    expect(discountPct(o(90, 10, "paid"))).toBeCloseTo(10, 5);
    expect(discountPct(o(100, 0, "paid"))).toBe(0);
  });
  it("conversão por faixa", () => {
    const r = conversionByBucket([o(100, 0, "paid"), o(100, 0, "sent"), o(97, 3, "paid"), o(80, 20, "sent")]);
    expect(r[0]).toMatchObject({ orders: 2, paid: 1, rate: 50 });
    expect(r[2]).toMatchObject({ orders: 1, paid: 1 });
    expect(r[4]).toMatchObject({ orders: 1, paid: 0 });
  });
});
