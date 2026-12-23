import { describe, expect, it } from "vitest";
import { boughtCarts, markBought } from "../../../supabase/functions/_shared/cart-bought";
import { cartResults, type CartRow } from "./cartResults";

const H = 3_600_000, D = 24 * H, now = Date.UTC(2026, 11, 23, 12), iso = (t: number) => new Date(t).toISOString();
const cart = (id: string, days: number, x: Partial<CartRow> = {}): CartRow => ({ id, at: now - days * D, value: 100, boughtAt: null, boughtValue: 0, owner: null, ...x });

describe("carrinho que virou compra", () => {
  it("casa por e-mail e por telefone, em até 30 dias", () => {
    const r = boughtCarts([{ id: "a", email: "A@x.com", at: iso(now - 5 * D) }, { id: "b", phone: "11 98888-7777", at: iso(now - 5 * D) }, { id: "velho", email: "v@x.com", at: iso(now - 40 * D) }, { id: "depois", email: "d@x.com", at: iso(now) }],
      [{ email: "a@x.com ", at: iso(now - 4 * D), value: 50 }, { phone: "5511988887777", at: iso(now - 3 * D), value: 70 }, { email: "v@x.com", at: iso(now), value: 9 }, { email: "d@x.com", at: iso(now - D), value: 9 }]);
    expect(r.map((x) => [x.id, x.value])).toEqual([["a", 50], ["b", 70]]);
  });
  it("dois carrinhos do mesmo cliente contam a venda uma vez, no mais recente", () => {
    const r = boughtCarts([{ id: "1", email: "a@x.com", at: iso(now - 9 * D) }, { id: "2", email: "a@x.com", at: iso(now - 2 * D) }], [{ email: "a@x.com", at: iso(now), value: 80 }]);
    expect(Object.fromEntries(r.map((x) => [x.id, x.value]))).toEqual({ 1: 0, 2: 80 });
  });
  it("telefone de vários e-mails não identifica o cliente", () => {
    expect(boughtCarts([{ id: "1", email: "a@x.com", phone: "11988887777", at: iso(now - D) }], [{ email: "b@x.com", phone: "11988887777", at: iso(now), value: 80 }])).toEqual([]);
  });
  it("grava só pedido do site ou do PDV, e segue sem o PDV", async () => {
    const saved: any[] = [], data: Record<string, any> = {
      abandoned_carts: [{ id: "1", customer_email: "a@x.com", updated_at: iso(now - D) }, { id: "2", customer_email: "m@x.com", updated_at: iso(now - D) }],
      magento_orders: [{ customer_email: "a@x.com", order_date: iso(now), total_amount: 30, payment_method: "pix" }, { customer_email: "m@x.com", order_date: iso(now), total_amount: 30, source_platform: "Mercado Livre" }],
    };
    const sb = { from: (t: string) => { let up: any; const q: any = new Proxy({}, { get: (_, k) => k === "then" ? (ok: any) => { if (up) saved.push(up); ok(data[t] ? { data: up ? null : data[t], error: null } : { data: null, error: { message: "x" } }); } : (...a: any[]) => { if (k === "update") up = { ...a[0] }; if (up && k === "eq") up.id = a[1]; return q; } }); return q; } };
    expect(await markBought(sb, now)).toBe(1); expect(saved).toEqual([{ id: "1", recovered_at: iso(now), recovered_value: 30 }]);
  });
});

describe("resultado do contato", () => {
  it("só credita contato antes da compra, a quem falou por último", () => {
    const r = cartResults([cart("a", 5, { boughtAt: now - D, boughtValue: 90 }), cart("b", 5, { boughtAt: now - 3 * D, boughtValue: 500 }), cart("c", 5, { owner: "ana" }), cart("novo", 0)],
      [{ cartId: "a", at: now - 4 * D, userId: "ana", how: "email" }, { cartId: "a", at: now - 2 * D, userId: "rui", how: "ligacao" }, { cartId: "b", at: now - 2 * D, userId: "ana", how: "email" }], now);
    expect([r.contacted, r.bought, r.revenue, r.hours]).toEqual([1, 1, 90, 24]);
    expect(r.people).toEqual([{ id: "rui", contacted: 1, bought: 1, revenue: 90 }]);
    expect(r.idle).toEqual({ n: 1, value: 100 }); expect(r.idleBy[0].id).toBe("ana"); expect(r.compare).toBeNull();
  });
  it("compara com carrinhos parados pelo mesmo tempo e só conclui com 30", () => {
    const free = Array.from({ length: 40 }, (_, i) => cart("f" + i, 40, i < 4 ? { boughtAt: now - 35 * D } : {})), early = cart("cedo", 40, { boughtAt: now - 40 * D + H });
    const run = (n: number) => { const t = Array.from({ length: n }, (_, i) => cart("t" + i, 40, i % 2 ? { boughtAt: now - 36 * D } : {})); return cartResults([...free, early, ...t], t.map((c) => ({ cartId: c.id, at: c.at + D, userId: "ana", how: "email" as const })), now).compare!; };
    expect(run(10).verdict).toBe("cedo"); const r = run(40);
    expect(r.contacted).toBe(40); expect(r.expected).toBeCloseTo(4); expect(r.bought).toBe(20); expect(r.verdict).toBe("funciona");
  });
});
