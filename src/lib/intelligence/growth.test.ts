import { describe, expect, it } from "vitest";
import { bestOrigins, customerWorth, fairSellers, whyChanged, type SaleRow } from "./growth";
import { demandForecast, runsOut } from "./demand";
import { cancellations, type CancelSale } from "./cancellations";
import { discountEffect, type SiteOrder } from "./discountEffect";
import { regionReach, UF_POP } from "../customer-regions";

const now = new Date("2026-12-22T12:00:00Z"), ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString().slice(0, 10);
const sale = (key: string, d: number, value: number, o: Partial<SaleRow> = {}): SaleRow => ({ key, name: key, phone: "", email: "", date: ago(d), value, order: `${key}-${d}`, ...o });

describe("crescimento", () => {
  it("as causas somam a diferença inteira", () => {
    const rows = [sale("x", 200, 1), ...[1, 2, 3, 4].map((i) => sale(`a${i}`, 5, 150)), sale("a1", 6, 90), ...[1, 2].map((i) => sale(`b${i}`, 40, 100))];
    const w = whyChanged(rows, 30, "antes", now)!;
    expect(w.diff).toBe(490); expect(w.effects.reduce((a, e) => a + e.value, 0)).toBeCloseTo(490, 6); expect(w.effects[0].value).toBeGreaterThan(0);
    expect(whyChanged(rows, 180, "ano", now)).toBeNull();
  });
  it("valor em 12 meses ignora quem ainda não completou o prazo", () => {
    const e = [{ key: "old", date: ago(900), value: 1, group: "Site" }, ...Array.from({ length: 20 }, (_, i) => [{ key: `c${i}`, date: ago(500), value: 100, group: "Site" }, { key: `c${i}`, date: ago(400), value: 50, group: "Loja" }, { key: `c${i}`, date: ago(100), value: 999, group: "Site" }, { key: `n${i}`, date: ago(100), value: 7, group: "Site" }]).flat()];
    const w = customerWorth(e, now);
    expect(w.all).toMatchObject({ customers: 20, first: 100, year: 150, backPct: 100 }); expect(w.groups.map((g) => g.group)).toEqual(["Site"]);
  });
  it("origem pela primeira compra", () => {
    const rows = Array.from({ length: 100 }, (_, i) => sale(`c${i}`, 50, i < 10 ? 1000 : 10, { channel: i < 50 ? "Corporativo" : "Site" }));
    const o = bestOrigins(rows, now); expect(o[0]).toMatchObject({ channel: "Corporativo", best: 10, index: 2 });
  });
  it("vendedor com carteira boa não ganha vantagem", () => {
    const rows: SaleRow[] = [];
    for (let i = 0; i < 80; i++) for (let d = 880 - (i % 30); d > 0; d -= 30) rows.push(sale(`c${i}`, d, i < 40 ? 1000 : 100, { seller: i < 40 ? "Rica" : "Simples" }));
    const f = fairSellers(rows, now); expect(f).toHaveLength(2); expect(Math.abs(f[0].index - f[1].index)).toBeLessThan(0.1);
  });
});
describe("previsão por produto", () => {
  it("copia a época do ano quando isso erra menos", () => {
    const months: Record<string, number> = {}; for (let y = 2024; y <= 2026; y++) for (let m = 1; m <= 12; m++) months[`${y}-${String(m).padStart(2, "0")}`] = m === 1 ? 300 : m >= 9 && m <= 11 ? 30 * (m - 8) : 60;
    const f = demandForecast({ geral: months, produtos: [{ sku: "A", nome: "Mesa", total: 1, meses: months }] }, now)!;
    expect(f.method).toBe("ano_anterior"); expect(f.products[0].d30).toBeGreaterThan(180);
  });
  it("dias até acabar", () => { expect(runsOut(5, [2, 2, 2])).toBe(2); expect(runsOut(6, [2, 2, 2])).toBeNull(); expect(runsOut(0, [1])).toBe(0); });
});
const c = (id: string, d: number, status_class: string, v: number, nome = "Maria Souza Lima"): CancelSale => ({ id, numero_pedido: id, data_pedido: ago(d), nome_cliente: nome, cliente: null, canal: "Site", categoria: "Site", forma_pagto: "PIX", vendedora: "Ana", status_class, valor_sem_frete: v, requisicao_parceiro: null, observacoes: null });
describe("cancelamentos", () => {
  it("desconta a recompra uma única vez", () => {
    const v = cancellations([c("1", 30, "cancelada", 100), c("2", 29, "cancelada", 100), c("3", 28, "faturada", 120), c("4", 27, "faturada", 500, "Outro Cliente")], ago(90));
    expect(v.value).toBe(200); expect(v.back).toBe(120); expect(v.channel[0]).toMatchObject({ lost: 80, orders: 2 });
  });
});
const so = (id: string, email: string, d: number, o: Partial<SiteOrder> = {}): SiteOrder => ({ increment_id: id, customer_name: "Cliente " + email, customer_email: email, customer_phone: null, order_date: ago(d), status: "complete", subtotal: 100, discount_amount: 0, total_amount: 100, coupon_code: null, payment_method: "pix", shipping_method: "sedex", source_platform: "Site", ...o });
describe("efeito do desconto", () => {
  it("separa quem já ia comprar de quem veio pelo cupom", () => {
    const cup = { coupon_code: "x10", discount_amount: 10 };
    const v = discountEffect([so("1", "a@a.com", 100), so("2", "a@a.com", 70), so("3", "a@a.com", 40, cup), so("4", "b@b.com", 40, cup), so("5", "c@c.com", 40, { ...cup, status: "canceled" })], ago(60), now);
    expect(v).toMatchObject({ couponCost: 20, anywayCost: 10, anywayOrders: 1 }); expect(v.coupons[0]).toMatchObject({ code: "X10", orders: 2, newPct: 50 });
  });
});
describe("alcance por estado", () => {
  it("estado grande com poucos clientes vem primeiro", () => {
    const st = (customers: number) => ({ name: "", total: customers * 100, customers, perCustomer: 100 }) as any;
    const r = regionReach(new Map([["PR", st(500)], ["SP", st(100)]])); expect(r[0].uf).toBe("MG"); expect(r.find((x) => x.uf === "SP")!.gap).toBeGreaterThan(20); expect(r.find((x) => x.uf === "PR")!.gap).toBe(0); expect(Object.keys(UF_POP)).toHaveLength(27);
  });
});
