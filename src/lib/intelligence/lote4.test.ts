import { describe, expect, it } from "vitest";
import { cartResults } from "./cartResults";
import { readTouch, touchDetails } from "./contacts";
import { splitCarts } from "./splitCarts";
import { refusedOrder, unpaidContacts, unpaidOrders, type SiteOrder } from "./unpaidOrders";

const D = 86400_000, now = Date.UTC(2026, 11, 23, 15), iso = (d: number) => new Date(now - d * D).toISOString();
const o = (id: string, email: string, d: number, status = "pending", total = 100): SiteOrder => ({ increment_id: id, customer_name: "Ana", customer_email: email, total_amount: total, status, order_date: iso(d), payment_method: "pix" });
const t = (email: string, d: number, how: any = "whatsapp", a = "nao_pago") => readTouch({ user_id: "u", created_at: iso(d), details: touchDetails({ name: "", phone: "", email }, a, how) })!;

describe("contato em pedido sem pagamento", () => {
  const orders = [o("1", "pagou@x.com", 6, "complete", 300), o("2", "novo@x.com", 6), o("3", "novo@x.com", 3, "processing", 80), o("4", "nada@x.com", 6), o("5", "nota@x.com", 6), o("6", "livre@x.com", 2)];
  const bought = [{ email: "nota@x.com", phone: null, day: iso(4).slice(0, 10), value: 50 }];
  it("conta o pedido pago, a nova compra e a nota, sem repetir a venda", () => {
    const touches = [t("pagou@x.com", 5), t("novo@x.com", 5, "email"), t("nada@x.com", 5, "ligacao"), t("nota@x.com", 5), t("nota@x.com", 4), t("livre@x.com", 1, "whatsapp", "ritmo")];
    const x = unpaidContacts(orders, bought, touches, unpaidOrders(orders, bought, new Date(now)).rows, now), r = cartResults(x.rows, x.contacts, now);
    expect([r.contacted, r.bought, r.revenue]).toEqual([4, 3, 430]); expect(r.idle).toEqual({ n: 1, value: 100 });
  });
  it("não credita compra anterior ao contato", () => {
    const l = [o("1", "a@x.com", 10), o("2", "a@x.com", 6, "complete")], x = unpaidContacts(l, [], [t("a@x.com", 8)], [], now);
    expect(cartResults(x.rows, x.contacts, now).revenue).toBe(100);
    const y = unpaidContacts([o("1", "a@x.com", 10)], [{ email: "a@x.com", phone: null, day: iso(9).slice(0, 10), value: 9 }], [t("a@x.com", 8)], [], now); expect(cartResults(y.rows, y.contacts, now).bought).toBe(0);
  });
  it("quem não vai comprar sai, só se disse depois do pedido", () => {
    const r = unpaidOrders([o("1", "a@x.com", 5)], [], new Date(now)).rows[0];
    expect([refusedOrder(r, [t("a@x.com", 4, "sem_interesse")]), refusedOrder(r, [t("a@x.com", 9, "sem_interesse")]), refusedOrder(r, [t("a@x.com", 4)])]).toEqual([true, false, false]);
  });
});
it("divide por valor, respeitando quem já atende e o que cada um tem", () => {
  const s = splitCarts([{ id: "1", value: 100 }, { id: "2", value: 60 }, { id: "3", value: 50 }, { id: "4", value: 10, known: "a" }, { id: "5", value: 5, known: "saiu" }], ["a", "b"], new Map([["b", 100]]));
  expect(s.map((x) => [x.id, x.carts.map((c) => c.id), x.known])).toEqual([["a", ["4", "1", "3"], 1], ["b", ["2", "5"], 0]]);
  expect(splitCarts([{ id: "1", value: 1 }], [], new Map())).toEqual([]);
});
