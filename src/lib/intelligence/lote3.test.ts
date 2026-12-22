import { describe, expect, it } from "vitest";
import { unpaidMessage, unpaidOrders, type SiteOrder } from "./unpaidOrders";
import { retention } from "./retention";
import type { LookSale } from "./lookalike";
import { nextActions } from "@/lib/next-action";
import { pendingMissed } from "@/lib/my-day";
import { regionTrend } from "@/lib/customer-regions";

const now = new Date("2026-12-22T15:00:00Z");
const ago = (n: number) => new Date(now.getTime() - n * 86400000).toISOString();

describe("pedidos sem pagamento", () => {
  const o = (id: string, x: Partial<SiteOrder>): SiteOrder => ({ increment_id: id, customer_name: "Ana Lima", customer_email: `${id}@x`, ship_phone: "11999990001", total_amount: 100, status: "pending", order_date: ago(5), payment_method: "pagarme_pix", source_platform: "Site", ...x });
  it("tira quem pagou depois, marketplace e pedido velho, e junta tentativas", () => {
    const r = unpaidOrders([
      o("1", { customer_email: "a@x", ship_phone: "11999990001" }), o("2", { customer_email: "a@x", ship_phone: null, status: "canceled", order_date: ago(6) }),
      o("3", { customer_email: "b@x", ship_phone: "11999990002" }), o("4", { customer_email: "outro@x", ship_phone: "5511999990002", status: "complete", order_date: ago(4) }),
      o("5", { ship_phone: "11999990005", source_platform: "Mercado Livre" }), o("6", { ship_phone: "11999990006", order_date: ago(50) }),
      o("7", { customer_email: "nota@x", ship_phone: "11999990007" }), o("8", { ship_phone: "11999990008", status: "fraud" }),
    ], [{ email: "NOTA@x", phone: null, day: ago(2).slice(0, 10) }], now);
    expect(r.rows.map((x) => [x.order, x.tries, x.method])).toEqual([["1", 2, "Pix"]]);
    expect(r.methods).toEqual([expect.objectContaining({ method: "Pix", orders: 6, unpaid: 5 })]);
    expect(unpaidMessage(r.rows[0])).toContain("Olá, Ana! Vi que o seu pedido 1 no nosso site ainda está sem pagamento");
  });
  it("compra anterior não resolve o pedido em aberto, e pedido de ontem não entra na taxa", () => {
    const r = unpaidOrders([o("1", { customer_email: "a@x", order_date: ago(1) }), o("2", { customer_email: "a@x", status: "complete", order_date: ago(20) })], [], now);
    expect(r.rows).toHaveLength(1); expect(r.methods[0]).toMatchObject({ orders: 1, unpaid: 0 });
  });
});

describe("clientes que voltam", () => {
  const s = (i: number, d: number, x: Partial<LookSale> = {}): LookSale => ({ numero_pedido: `${i}-${d}`, data_pedido: ago(d).slice(0, 10), cliente: `C${i}`, nome_cliente: null, customer_phone: `1199${String(9000000 + i)}`.padEnd(11, "0"), estado: "SP", tipo_cliente: null, canal: "Site", valor_faturavel: 100, vendedora: "Ana", ...x });
  it("calcula só o que já teve prazo e acha quem está na hora", () => {
    const rows = [...Array.from({ length: 30 }, (_, i) => [s(i, 210), s(i, 170)]).flat(), ...Array.from({ length: 10 }, (_, i) => s(100 + i, 210)), s(200, 42), s(201, 2), s(202, 42, { canal: "Mercado Livre" })];
    const r = retention(rows, now);
    expect(r.medianGap).toBe(40);
    expect(r.cohorts.find((c) => c.customers === 40)).toMatchObject({ d30: 0, d90: 75 });
    expect(r.cohorts[0]).toMatchObject({ month: "2026-12", d30: null });
    expect(r.due.map((d) => d.name)).toEqual(["C200"]);
    expect([r.newValue, r.backValue]).toEqual([200, 0]);
  });
  it("duas notas no mesmo dia não contam como volta", () => {
    const r = retention([s(1, 200), s(1, 200, { numero_pedido: "x" })], now);
    expect(r.cohorts[0]).toMatchObject({ customers: 1, d90: 0 });
  });
});

describe("próxima ação", () => {
  const base = { title: "João Silva", orders: [], convs: [], calls: [], summaries: {}, carts: [], waitlist: [], quotes: [], surveys: [] };
  it("reclamação vem antes de venda", () => {
    const a = nextActions({ ...base, surveys: [{ rating: 2, order_number: "9", sent_at: ago(5) }], quotes: [{ status: "sent", total_value: 500, created_at: ago(3) }] }, now);
    expect(a.map((x) => x.title)).toEqual(["Resolver a reclamação antes de vender", "Cobrar a proposta em aberto"]);
  });
  it("não cobra proposta nem carrinho de quem já comprou depois", () => {
    expect(nextActions({ ...base, orders: [{ numero: "1", data: ago(1), valor: 500 }], quotes: [{ status: "sent", total_value: 500, created_at: ago(3) }], carts: [{ total_value: 9, cart_created_at: ago(4) }] }, now)).toEqual([]);
  });
  it("não chama telefone pelo nome", () => {
    expect(nextActions({ ...base, title: "47 99999-1234", convs: [{ status: "open" }] }, now)[0].message).toMatch(/^Olá! /);
  });
});

it("chamadas perdidas: junta o mesmo número e tira as já retornadas", () => {
  const m = (id: string, n: string | null, d: number) => ({ id, remote_party: n, started_at: ago(d) });
  const r = pendingMissed([m("a", "11999990001", 1), m("b", "+5511999990001", 2), m("c", "11999990002", 1), m("d", null, 1), m("e", "11999990003", 1)],
    [{ remote_party: "5511999990002", started_at: ago(0.5), status: "completed" }, { remote_party: "11999990001", started_at: ago(1.5), status: "completed" }, { remote_party: "11999990003", started_at: ago(0.5), status: "failed" }]);
  expect(r.map((x) => [x.id, x.times])).toEqual([["a", 2], ["d", 1], ["e", 1]]);
});

it("crescimento por estado ignora base pequena e só compara o ano se houver histórico", () => {
  const r = (state: string, d: number, value: number) => ({ key: "", name: "", phone: "", email: "", order: "", date: ago(d).slice(0, 10), value, state });
  const t = regionTrend([r("SP", 10, 3000), r("São Paulo", 100, 2000), r("RJ", 10, 5000), r("RJ", 100, 50)], now);
  expect(t.find((x) => x.uf === "SP")).toMatchObject({ pct: 50, yoy: null }); expect(t.find((x) => x.uf === "RJ")!.pct).toBeNull();
  expect(regionTrend([r("SP", 10, 3000), r("SP", 370, 1500), r("SP", 500, 1)], now)[0].yoy).toBe(100);
});
