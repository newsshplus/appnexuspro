import { expect, it } from "vitest";
import { deals, type Quote } from "./lot8";
import { dispatch, dropped, ownerless, quotePlan, splitOrders, workDays, type SentOrder } from "./lot9";

const now = new Date("2026-12-23T15:00:00Z"), ago = (n: number) => new Date(now.getTime() - n * 86400_000).toISOString(), day = (n: number) => ago(n).slice(0, 10);
const buy = (key: string, n: number, o: object = {}) => ({ key, name: key, phone: "", email: `${key}@x.com`, date: day(n), value: 100, seller: "Ana", ...o });
it("acha o tipo de produto que o cliente ativo deixou de levar", () => {
  const i = (who: string, descricao: string, ...d: number[]) => d.map((n) => ({ sku: "a", descricao, cliente: who, customer_email: `${who}@x.com`, customer_phone: null, valor_faturavel: 200, data_pedido: day(n) }));
  const rows = [...i("ana", "Graxa Azul 1kg", 400, 340, 280), ...i("ana", "Luva de Couro", 200, 100, 30), ...i("sumiu", "Graxa Azul 1kg", 400, 340, 280), ...i("fiel", "Graxa Azul 1kg", 400, 200, 40), ...i("fiel", "Luva de Couro", 20, 10), ...i("lento", "Graxa Azul 1kg", 700, 500, 250), ...i("lento", "Luva de Couro", 90, 50)];
  const r = dropped(rows, [buy("ana", 30)], false, now); expect(r.map((d) => d.person.name)).toEqual(["ana"]); expect(r[0]).toMatchObject({ family: "graxa", usual: 60, since: 280, yearly: 600, still: ["luva"], person: { seller: "Ana" } });
  expect(dropped(rows, [], true, now)).toEqual([]);
});
it("carteira sem dono respeita quem está ativo e quem já foi entregue no CRM", () => {
  const rows = [buy("a", 5), buy("b", 100, { seller: "Beto", value: 900 }), buy("c", 90, { seller: "Beto" }), buy("d", 10, { seller: "Site" }), buy("e", 10, { seller: "" }), buy("f", 500, { seller: "" }), buy("g", 100, { seller: "Beto" })];
  const r = ownerless(rows, [["u1", "ana"], ["u2", "Beto"], ["u3", "Nova"]], [{ phone_normalized: null, email_normalized: "c@x.com", assigned_to: "u3" }, { phone_normalized: null, email_normalized: "g@x.com", assigned_to: "u2" }], now);
  expect(r.map((g) => [g.seller, g.why, g.clients.map((c) => c.person.key)])).toEqual([["Beto", "parou", ["b", "g"]], ["Site", "vinculo", ["d"]], ["", "sem", ["e"]]]);
});
it("frete repetido conta uma vez por nota e só entre pedidos próximos", () => {
  const o = (key: string, n: number, order: string, freight: number) => buy(key, n, { order, freight });
  const r = splitOrders([o("x", 60, "1-1", 30), o("x", 60, "1-2", 30), o("x", 55, "2", 50), o("x", 50, "3", 40), o("x", 10, "4", 20), ...[150, 110, 70, 30].map((n, i) => o("longe", n, `9${i}`, 30)), ...[9, 8, 7, 6].map((n, i) => o("gratis", n, `8${i}`, 0))], now);
  expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ orders: 4, trips: 2, freight: 140, saved: 70, person: { key: "x" } });
});
it("despacho aprende o prazo e só cobra pedido pago", () => {
  expect(workDays(20444, 20451)).toBe(5);
  const o = (id: string, n: number, x: Partial<SentOrder> = {}): SentOrder => ({ increment_id: id, customer_name: id, customer_email: null, customer_phone: null, order_date: ago(n), status: "processing", total_amount: 100, shipping_method: "flat", payment_method: "pix", source_platform: null, ...x });
  const sent = Array.from({ length: 40 }, (_, i) => o(`1000${10 + i}`, 40 + i, { status: "complete" })), freight = sent.map((x, i) => ({ numero_pedido_magento: x.increment_id, data_emissao: day(40 + i - 1), transportadora: "T" }));
  const r = dispatch([...sent, o("200001", 14), o("200002", 0), o("200003", 14, { status: "canceled" }), o("200004", 14, { shipping_method: "retirada_loja" }), o("200005", 14, { status: "pending_payment" })], freight, now);
  expect(r).toMatchObject({ slow: 1, measured: 40, value: 100 }); expect(r.waiting.map((w) => w.order.increment_id)).toEqual(["200001"]); expect(dispatch([o("200001", 14)], [], now)).toMatchObject({ usual: null, slow: 3 });
});
it("quantos orçamentos pedem o valor desejado", () => {
  const q = (i: number, age: number, paid: boolean): Quote => ({ id: `q${i}`, created_at: ago(age), paid_at: paid ? ago(age - 4) : null, status: paid ? "paid" : "sent", seller_id: "s", seller_name: null, customer_name: null, customer_email: `c${i}@x.com`, customer_phone: null, subtotal: 0, discount_value: 0, shipping_value: 0, total_value: 1000, payment_mode: null, items: null, whatsapp_conversation_id: null });
  const list = deals(Array.from({ length: 40 }, (_, i) => q(i, 60 + i, i % 4 === 0)), now.getTime()), r = quotePlan(list, 10000, "2027-01-22", now)!;
  expect(r).toMatchObject({ closed: 40, rate: 25, ticket: 1000, toClose: 4, open: 0, need: 40, better: 34, pace: 0, workdays: 23, tight: false }); expect(quotePlan(list, 10000, "2026-12-24", now)!.tight).toBe(true); expect(quotePlan(list, 0, "2027-01-22", now)).toBeNull(); expect(quotePlan(list.slice(0, 5), 1, "2027-01-22", now)).toBeNull();
});
