import { describe, expect, it } from "vitest";
import { deals, freightEffect, persistence, reopen, seasonal, specialties, type Quote } from "./lot8";

const now = Date.parse("2026-12-23T12:00:00Z"), ago = (n: number) => new Date(now - n * 86400_000).toISOString(); let id = 0;
const q = (o: Partial<Quote> & { age?: number }): Quote => { const { age = 60, ...r } = o, k = ++id; return { id: `q${k}`, created_at: ago(age), paid_at: null, status: "sent", seller_id: "s1", seller_name: "Ana", customer_name: "C", customer_email: null, customer_phone: `4799${String(1000000 + k)}`, subtotal: 100, discount_value: 0, shipping_value: 0, total_value: 100, payment_mode: null, items: [{ sku: "a", name: "Paleteira manual", quantity: 1, unit_price: 100 }], whatsapp_conversation_id: null, ...r }; };
describe("clientes da época", () => {
  const p = (key: string, age: number, value = 100) => ({ key, name: key, phone: "", email: "", date: ago(age).slice(0, 10), value });
  it("lista quem comprou nesta época e não voltou, sem quem compra o ano todo", () => {
    const r = seasonal([p("dois", 350, 100), p("dois", 715, 300), p("um", 340), p("voltou", 350), p("voltou", 5), p("fora", 200), ...[320, 350, 390, 420, 450, 480].map((d) => p("sempre", d)), p("antigo", 800)], new Date(now));
    expect(r.list.map((c) => [c.key, c.years, c.value])).toEqual([["dois", 2, 200], ["um", 1, 100]]); expect(r.rate).toBeNull();
  });
  it("prova com o ano anterior", () => {
    const rows = Array.from({ length: 40 }, (_, i) => [p(`e${i}`, 715), ...(i < 20 ? [p(`e${i}`, 350)] : []), p(`o${i}`, 850), ...(i < 4 ? [p(`o${i}`, 350)] : [])]).flat();
    expect(seasonal(rows, new Date(now))).toMatchObject({ rate: 50, base: 10, sample: 40 });
  });
});
it("orçamento refeito é a mesma negociação; depois de pago começa outra", () => {
  const phone = "47999991111", l = deals([q({ customer_phone: phone, age: 40 }), q({ customer_phone: "55" + phone, age: 35, status: "paid", paid_at: ago(34) }), q({ customer_phone: phone, age: 30 }), q({ customer_phone: phone, age: 5 }), q({ status: "draft" })], now);
  expect(l.map((d) => [d.paid, d.closed])).toEqual([[true, true], [false, true], [false, false]]);
});
it("acha o ponto em que o frete derruba a venda, sem confundir com o tamanho do pedido", () => {
  const mk = (n: number, won: number, total: number, ship: number) => Array.from({ length: n }, (_, i) => q({ total_value: total + ship, shipping_value: ship, status: i < won ? "paid" : "sent" }));
  const bad = freightEffect(deals([...mk(30, 18, 100, 3), ...mk(30, 18, 1000, 30), ...mk(30, 3, 100, 20), ...mk(30, 3, 1000, 200), q({ age: 3, total_value: 120, shipping_value: 20 }), q({ age: 3, total_value: 103, shipping_value: 3 })], now), now)!;
  expect(bad.limit).toBe(5); expect(bad.drop).toBeCloseTo(50); expect(bad.open).toHaveLength(1);
  // Pequenos fecham menos e têm frete pesado, mas dentro de cada tamanho o frete não muda nada.
  expect(freightEffect(deals([...mk(20, 4, 100, 3), ...mk(40, 8, 100, 20), ...mk(40, 24, 1000, 30), ...mk(20, 12, 1000, 200)], now), now)!.limit).toBeNull(); expect(freightEffect([], now)).toBeNull();
});
it("destaque só com amostra e folga", () => {
  const mk = (s: string, n: number, won: number) => Array.from({ length: n }, (_, i) => q({ seller_id: s, seller_name: s, status: i < won ? "paid" : "sent" }));
  const r = specialties(deals([...mk("bia", 20, 14), ...mk("rui", 20, 5), ...mk("leo", 3, 3)], now), new Map([["bia", "Bia"]]));
  expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ family: "paleteira", best: { seller: "Bia" } }); expect(r[0].sellers.map((s) => s.seller)).toEqual(["Bia", "rui"]); expect(specialties(deals([...mk("bia", 10, 5), ...mk("rui", 10, 5)], now))[0].best).toBeNull();
});
it("conta dias de contato até a venda e acha quem foi largado", () => {
  const m = (c: string, ...d: number[]) => d.map((x) => ({ conversation_id: c, created_at: ago(x) })), won = Array.from({ length: 20 }, (_, i) => q({ whatsapp_conversation_id: `w${i}`, status: "paid", paid_at: ago(55) }));
  const r = persistence(deals([...won, q({ whatsapp_conversation_id: "l", total_value: 500 }), q({ whatsapp_conversation_id: "o", age: 8 }), q({ whatsapp_conversation_id: "ok", age: 8 })], now), [...won.flatMap((_, i) => m(`w${i}`, 60, 60, 58, 50)), ...m("l", 60), ...m("o", 8), ...m("ok", 8, 4)], now);
  expect(r).toMatchObject({ won: 20, enough: 2, lost: 1, lostEarly: 1, lostValue: 500 }); expect(r.upTo.slice(0, 2)).toEqual([0, 100]); expect(r.open.map((x) => x.deal.quote.whatsapp_conversation_id)).toEqual(["o"]);
});
it("reabre só com motivo verdadeiro", () => {
  const cat = { price: new Map([["A", 90], ["B", 100]]), qty: new Map([["A", 5], ["B", 5]]) }, b = (o: object) => [{ sku: "b", name: "B", quantity: 1, unit_price: 100, ...o }];
  const l = deals([q({ customer_name: "caiu" }), q({ customer_name: "avista", payment_mode: "vista", items: [{ sku: "a", name: "A", quantity: 1, unit_price: 90 }] }), q({ customer_name: "igual", items: b({}) }), q({ customer_name: "desconto", items: [{ sku: "a", name: "A", quantity: 1, unit_price: 100, discount_percent: 12 }] }), q({ customer_name: "falta", items: [{ sku: "a", name: "A", quantity: 9, unit_price: 100 }] }), q({ customer_name: "voltou", items: b({}), lost_reason: "Sem estoque" }), q({ customer_name: "comprou", customer_phone: "47988887777" }), q({ customer_name: "novo", age: 2 })], now);
  const r = reopen(l, cat, [{ phone: "5547988887777", email: "", date: ago(10).slice(0, 10) }], now); expect(r.map((x) => [x.deal.quote.customer_name, x.kind]).sort()).toEqual([["avista", "preco"], ["caiu", "preco"], ["voltou", "estoque"]]); expect(r.find((x) => x.deal.quote.customer_name === "avista")!.now).toBeCloseTo(81);
});
