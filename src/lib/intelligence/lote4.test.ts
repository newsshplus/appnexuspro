import { describe, expect, it } from "vitest";
import { newContacts, saveAutoContacts } from "../../../supabase/functions/_shared/auto-contacts";
import { ownerOf } from "../../../supabase/functions/_shared/recovery-alert";
import { weekMoney } from "../../../supabase/functions/_shared/recovery-week";
import { cartResults } from "./cartResults";
import { codesOf, readTouch, touchDetails } from "./contacts";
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
it("sorteia em quantidades iguais, respeitando quem já atende", () => {
  const l = [{ id: "1", value: 100 }, { id: "2", value: 60 }, { id: "3", value: 50 }, { id: "5", value: 5, known: "saiu" }], s = splitCarts([...l, { id: "4", value: 10, known: "a" }], ["a", "b"]);
  expect(Object.fromEntries(s.map((x) => [x.id, [x.carts.length, x.known]]))).toEqual({ a: [3, 1], b: [2, 0] }); expect(s.flatMap((x) => x.carts).length).toBe(5);
  expect(splitCarts(l, [])).toEqual([]);
});
describe("sorteio do cliente sem vendedor", () => {
  const S = [{ user_id: "a", seller_name: "Ana" }, { user_id: "b", seller_name: "Bia" }], lead = (key: string, seller = "") => ({ key, seller, source: "carrinho" }) as any;
  it("é estável, reparte entre todos e não mexe em cliente com vendedor", () => {
    const got = Array.from({ length: 400 }, (_, i) => ownerOf(lead(`c${i}@x.com`), S, ["a", "b"])); expect(got.filter((x) => x === "a").length).toBeGreaterThan(150); expect(got.filter((x) => x === "b").length).toBeGreaterThan(150);
    expect(got).toEqual(got.map((_, i) => ownerOf(lead(`c${i}@x.com`), S, ["b", "a"])));
    expect([ownerOf(lead("x", "Bia"), S, ["a"]), ownerOf(lead("x", "Saiu da loja"), S, ["a"]), ownerOf(lead("x"), S)]).toEqual(["b", "", ""]);
  });
});
describe("contato registrado sozinho", () => {
  const at = (d: number) => now - d * D, cart = (x: any = {}) => ({ analysis: "carrinho" as const, email: "a@x.com", phone: "11 98888-7777", at: at(10), until: null, ...x }), talk = (d: number, x: any = {}) => ({ phone: "551188887777", userId: "u", at: at(d), how: "whatsapp" as const, ...x });
  it("casa sem o nono dígito, uma vez a cada 3 dias por pessoa", () => {
    const r = newContacts([cart()], [talk(11), talk(9), talk(8), talk(5), talk(8, { userId: "v", how: "ligacao" })], []);
    expect(r.map((x) => [x.user_id, x.created_at])).toEqual([["u", iso(9)], ["v", iso(8)], ["u", iso(5)]]);
    expect(newContacts([cart()], [talk(9), talk(5)], r.map((x) => readTouch(x)!))).toEqual([]);
    expect(readTouch(r[1])).toMatchObject({ analysis: "carrinho", how: "ligacao", codes: codesOf({ name: "", email: "a@x.com", phone: "11988887777" }) });
  });
  it("não conta depois da compra nem em telefone de vários clientes", () => {
    expect(newContacts([cart({ until: at(9.5) })], [talk(9)], [])).toEqual([]);
    expect(newContacts([cart(), cart({ email: "b@x.com" })], [talk(9)], [])).toEqual([]);
  });
  it("lê conversas e chamadas e grava só código do cliente", async () => {
    const saved: any[] = [], data: Record<string, any[]> = {
      abandoned_carts: [{ customer_email: "a@x.com", phone: "11988887777", updated_at: iso(6) }], magento_orders: [{ customer_email: "p@x.com", customer_phone: "21977776666", order_date: iso(6), payment_method: "pix" }],
      whatsapp_conversations: [{ id: "c1", contact_phone: "5511988887777" }, { id: "c2", contact_phone: "5531999990000" }], whatsapp_messages: [{ conversation_id: "c1", sent_by: "u", created_at: iso(5), status: "sent" }],
      nexuspro_telephony_call_sessions: [{ assigned_user_id: "v", remote_party: "021977776666", started_at: iso(4), duration_seconds: 60 }, { assigned_user_id: "w", remote_party: "21977776666", started_at: iso(4), duration_seconds: 20 }], activity_logs: [],
    };
    const sb = { from: (t: string) => { const q: any = new Proxy({}, { get: (_, k) => k === "then" ? (ok: any) => ok({ data: data[t], error: null }) : (...a: any[]) => { if (k === "insert") saved.push(...a[0]); return q; } }); return q; } };
    expect(await saveAutoContacts(sb, now)).toBe(2); expect(saved.map((x) => [x.user_id, JSON.parse(x.details).a, JSON.parse(x.details).h])).toEqual([["v", "nao_pago", "ligacao"], ["u", "carrinho", "whatsapp"]].reverse());
    expect(JSON.stringify(saved)).not.toMatch(/@|8888/);
    data.cart_recovery_log = []; data.activity_logs = saved; data.abandoned_carts[0] = { ...data.abandoned_carts[0], id: "k", total_value: 90, recovered_at: iso(3), recovered_value: 80 }; Object.assign(data.magento_orders[0], { increment_id: "9", status: "pending", total_amount: 40 });
    expect(await weekMoney(sb, saved.map((x) => readTouch(x)!), [], now)).toMatch(/^ Nos contatos dos últimos 30 dias: carrinhos, 1 de 1 viraram venda \(R\$\s80\); pedidos sem pagamento, 0 de 1 viraram venda \(R\$\s0\)\.$/);
    expect(await weekMoney(sb, [], [], now)).toMatch(/^ Parados sem nenhum contato: 1 pedido sem pagamento \(R\$\s40\)\.$/);
  });
});
