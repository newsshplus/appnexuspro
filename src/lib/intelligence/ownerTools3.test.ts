import { describe, expect, it } from "vitest";
import { leadCode, type Contact, type Purchase } from "../../../supabase/functions/_shared/recovery";
import { channelFit } from "./channelFit";
import { companyKey, creditLimits, type Analysis } from "./creditLimit";
import { recoveryProof } from "./recoveryProof";
import { atMost, pathOf, seoTraffic } from "./seoTraffic";
import { supplierScore } from "./supplierScore";
import { suspicious, type CheckOrder } from "./suspicious";

const now = new Date("2026-12-22T12:00:00Z"), back = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10), dayN = (n: number) => Math.floor(Date.parse(back(n)) / 86_400_000);

describe("prova da recuperação", () => {
  // 200 clientes com uma compra há 200 dias; 40 receberam contato há 60 dias.
  const buy = (i: number, n: number): Purchase => ({ key: `c${i}`, name: `C${i}`, phone: `119${String(10000000 + i)}`, email: "", date: back(n), value: 100 });
  const base = Array.from({ length: 200 }, (_, i) => buy(i, 200)), touch = (i: number, x: Partial<Contact> = {}): Contact => ({ code: leadCode(`c${i}`), source: "segunda", how: "ligacao", p: 0.1, value: 100, day: dayN(60), ...x });
  const contacts = Array.from({ length: 40 }, (_, i) => touch(i)), rest = Array.from({ length: 16 }, (_, i) => buy(100 + i, 50));
  it("prova quando a diferença é grande e não prova quando é igual", () => {
    const good = recoveryProof(contacts, [...base, ...rest, ...Array.from({ length: 20 }, (_, i) => buy(i, 50))], now); expect(good).toMatchObject({ contacted: 40, bought: 20, verdict: "funciona" }); expect(good.expected).toBeCloseTo(4);
    expect(recoveryProof(contacts, [...base, ...rest, ...Array.from({ length: 4 }, (_, i) => buy(i, 50))], now).verdict).toBe("sem_prova");
  });
  it("carrinho não entra, contato recente espera e poucos contatos não concluem", () => {
    expect(recoveryProof([touch(1, { source: "carrinho" }), touch(2, { day: dayN(10) })], base, now).contacted).toBe(0);
    expect(recoveryProof(contacts.slice(0, 10), [...base, ...Array.from({ length: 10 }, (_, i) => buy(i, 50))], now).verdict).toBe("cedo");
  });
});

it("canais: taxa e frete por item, prejuízo e onde anunciar", () => {
  const o = (id: number, plat: string, sku: string, v: number, pay = "pix") => ({ increment_id: String(id), customer_name: "A", customer_email: null, customer_phone: null, order_date: back(5), subtotal: v, discount_amount: 0, shipping_amount: 0, payment_method: pay, shipping_method: null, source_platform: plat, magento_order_items: [{ sku, name: sku, qty_ordered: 1, row_total: v, base_cost: null }] }) as any;
  const orders = [...Array.from({ length: 5 }, (_, i) => o(i, "Site", "A", 100)), ...Array.from({ length: 5 }, (_, i) => o(10 + i, "Mercado Livre", "A", 100)), ...Array.from({ length: 20 }, (_, i) => o(20 + i, "Mercado Livre", "B", 100)), ...Array.from({ length: 5 }, (_, i) => o(50 + i, "Site", "C", 200)), o(90, "Site", "SEM", 10)];
  const f = { pct: 0, fixed: 0 }, v = channelFit(orders, new Map(), new Map([["A", 85], ["B", 50], ["C", 100]]), { tax: 0, commission: 0, packing: 0, fees: { Pix: f, Boleto: f, "Cartão": f, "Mercado Livre": { pct: 20, fixed: 0 } } });
  const get = (s: string) => v.products.find((p) => p.sku === s)!; expect(get("A").best!.channel).toBe("Site"); expect(get("A").losing.map((x) => x.channel)).toEqual(["Mercado Livre"]); expect(get("A").losing[0].profit).toBeCloseTo(-25);
  expect(get("C").chances[0]).toMatchObject({ channel: "Mercado Livre", unitProfit: 60, samePrice: 250 }); expect(v.noCost).toBe(1); expect(get("SEM")).toBeUndefined();
  expect(channelFit(orders, new Map(), new Map([["C", 100]]), { tax: 0, commission: 0, packing: 0, fees: {} }).products[0].chances).toEqual([]);
});

it("fornecedor: prazo, preço, atraso atual e nada de nota sem dado", () => {
  const br = (n: number) => back(n).split("-").reverse().join("/"), s = (supplier: string, order: string, paid: number, ship: number | null) => ({ supplier, order, paid: br(paid), shipped: ship === null ? "" : br(ship), arrived: "" });
  const r = supplierScore([s("Bom", "1", 300, 270), s("Bom", "2", 200, 169), s("bom ", "3", 150, 121), s("Ruim", "4", 300, 220), s("Ruim", "5", 250, 130), s("Ruim", "6", 200, 110), s("Bom", "7", 60, null), s("Novo", "8", 20, 5)], Array.from({ length: 3 }, () => ({ currency: "USD", mixed: false, items: [{ supplier: "Bom", unit: 10 }, { supplier: "Ruim", unit: 12 }] })), [], now);
  expect(r.map((x) => x.supplier)).toEqual(["BOM", "RUIM", "NOVO"]); expect(r[0].note!).toBeGreaterThan(r[1].note!); expect(r[0].late[0]).toMatchObject({ order: "7", days: 60, usual: 30 }); expect(r[2].note).toBeNull(); expect(r[1].parts.find((p) => p.key === "preco")!.note).toBe(6);
});

it("limite: histórico manda, análise só diminui, atraso e CPF zeram", () => {
  const b = (key: string, name: string, x = {}) => Array.from({ length: 12 }, (_, i) => ({ key, name, email: "", date: back(10 + i * 30), value: 3000, ...x })), a = (company_name: string, verdict: string, x: Partial<Analysis> = {}): Analysis => ({ company_name, document_type: "cnpj", verdict, created_at: back(20), snapshot: {}, ...x });
  const r = creditLimits([...b("1", "Alfa Ferragens Ltda"), ...b("2", "Beta Ferragens SA"), ...b("3", "Gama Ferragens"), ...b("4", "Delta"), ...b("5", "Marketplace", { channel: "Mercado Livre" }), { key: "6", name: "Novo", email: "", date: back(5), value: 9000 }], [a("ALFA FERRAGENS", "aprovado", { snapshot: { policy: { bureauLimit: 2000 } } }), a("Beta Ferragens", "reprovado"), a("Gama Ferragens", "aprovado", { document_type: "cpf" })], { "x4": 1 }, (k) => `x${k}`, now), of = (k: string) => r.find((x) => x.key === k);
  expect(of("1")!.limit).toBe(2000); expect(of("2")!.limit).toBe(0); expect(of("3")!.limit).toBe(0); expect(of("4")).toMatchObject({ limit: 0, blocked: true, analysis: "falta" }); expect(of("5")).toBeUndefined(); expect(of("6")).toBeUndefined(); expect(companyKey("Ação & Cia. Ltda")).toBe("ACAO");
});

it("pedido suspeito precisa de dois sinais; cliente antigo e Pix ficam fora", () => {
  const o = (id: string, x: Partial<CheckOrder>): CheckOrder => ({ increment_id: id, customer_name: "Ana Lima", customer_email: `${id}@x.com`, customer_phone: `1199${String(1000000 + Number(id))}`, ship_state: "SP", order_date: `${back(100)}T12:00:00Z`, status: "complete", total_amount: 100, payment_method: "creditcard", source_platform: "Site", ...x });
  const base = Array.from({ length: 60 }, (_, i) => o(String(100 + i), {})), hot = { order_date: `${back(1)}T12:00:00Z`, status: "processing", total_amount: 9000 };
  const orders = [...base, o("1", { ...hot, ship_state: "BA" }), o("2", hot), o("3", { ...hot, ship_state: "BA", payment_method: "pix" }), o("4", { ...hot, ship_state: "BA", customer_email: "100@x.com" })], r = suspicious(orders, new Set(), now);
  expect(r.list.map((x) => x.order)).toEqual(["1"]); expect(r.list[0].signs).toHaveLength(2); expect(suspicious(orders, new Set(["1"]), now).list).toEqual([]);
});

it("visitas × vendas: só diferença que não é acaso, com causa provável", () => {
  const f = (s: string, price = 100) => ({ product_id: s, title: s, link: `https://loja.com/${s}.html`, price }), p = (s: string, users: number) => ({ path: `/${s.toUpperCase()}.html?x=1`, users, views: users }), order = (sku: string, plat = "Site") => ({ source_platform: plat, magento_order_items: [{ sku, qty_ordered: 1, row_total: 100 }, { sku, qty_ordered: 1, row_total: 0 }] });
  const ga = { pages: [p("bom", 1000), p("ruim", 1000), p("carr", 1000), p("zero", 1000), p("novo", 20), { path: "/contato", users: 50, views: 50 }], organic: [{ path: "/bom.html", sessions: 300 }], carts: [{ path: "/carr.html", adds: 40 }] };
  const v = seoTraffic(ga, ["bom", "ruim", "carr", "zero", "novo", "fora"].map((s) => f(s)), [...Array.from({ length: 30 }, () => order("bom")), ...Array.from({ length: 4 }, () => order("fora", "Mercado Livre"))], new Map([["zero", 0], ["bom", 5]]));
  expect(Object.fromEntries(v.noSale.map((r) => [r.sku, r.cause]))).toEqual({ ruim: "pagina", carr: "carrinho", zero: "estoque" }); expect(v.noGoogle.map((r) => r.sku)).toEqual(["fora"]); expect(v.matched).toBe(5); expect(atMost(0, 3)).toBeCloseTo(0.0498, 3); expect(pathOf("https://x.com/A%C3%A7o/?a=1")).toBe("/aço");
});
