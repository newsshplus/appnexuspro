import { describe, expect, it } from "vitest";
import { freightOver, outletGuests, outletItems, outletText, routeUrl, spokenDate, tvNumbers, visitsIn, type FreightRow } from "./fieldTools";

const now = new Date(2026, 11, 22, 10); // terça
it("frete: só compara nota com os dois valores e ignora arredondamento", () => {
  const f = (id: string, q: number, p: number, t = "Rapidão"): FreightRow => ({ id, numero_nf: id, transportadora: t, valor_cotacao: q, valor_pago_transportadora: p, valor_frete_cliente: 0, numero_conhecimento: null, data_emissao: "2026-12-01", empresa: "HF" });
  const r = freightOver([f("1", 100, 150), f("2", 100, 104), f("3", 0, 90), f("4", 200, 180, "RAPIDÃO"), f("5", 10, 90, "Cliente Retirou")]);
  expect(r).toMatchObject({ total: 50, checked: 3, missing: 1 }); expect(r.carriers).toHaveLength(1); expect(r.carriers[0].checked).toBe(3);
});
it("outlet: um convite por pessoa, com só o que interessa a ela, e aviso abaixo do custo", () => {
  const items = outletItems([{ sku: "A", name: "Motor", price: 100, qty: 1 }, { sku: "B", name: "Bomba", price: 50, qty: 1 }, { sku: "C", name: "Sem", price: null, qty: 1 }], new Map([["A", 90]]), 20);
  expect(items.map((i) => [i.offer, i.loss])).toEqual([[80, true], [40, false]]);
  const g = outletGuests([{ sku: "A", people: [{ name: "Ana Lima", phone: "47999991234", why: "x" }] }, { sku: "B", people: [{ name: "Ana", phone: "47999991234", email: "a@x.com", why: "y" }, { name: "Bia", phone: "", email: "b@x.com", why: "z" }] }]);
  expect(g).toHaveLength(2); expect(g[0]).toMatchObject({ name: "Ana Lima", email: "a@x.com" }); const t = outletText(g[1], items, "2026-12-31"); expect(t).toContain("Bomba"); expect(t).not.toContain("Motor"); expect(t).toContain("31/12/2026");
});
it("visitas: quem comprava sempre e parou sobe; rota em ordem de CEP", () => {
  const c = (key: string, total: number, orders: number, daysSince: number, x = {}) => ({ key, name: key, phone: "", email: "", seller: "", orders, total, lastDate: "", daysSince, lastProduct: "", state: "SC", city: "Joinville", ...x });
  expect(visitsIn([c("novo", 1000, 5, 3), c("ativo", 1100, 5, 40), c("parou", 1000, 5, 200), c("fora", 9000, 5, 200, { city: "Lages" }), c("ml", 9000, 5, 200, { email: "x@mercadolivre.com" })], "JOINVILLE", "SC").map((v) => v.c.key)).toEqual(["parou", "ativo", "novo"]);
  const u = decodeURIComponent(routeUrl([{ name: "b", address: "Rua B", cep: "89210" }, { name: "a", address: "Rua A", cep: "89200" }])); expect(u).toContain("destination=Rua B&waypoints=Rua A"); expect(routeUrl([])).toBe("");
});
describe("data falada", () => {
  it.each([["cliente quer desconto, ligar amanhã", "2026-12-23"], ["retornar em quinze dias", "2027-01-06"], ["falar com ele daqui a 2 semanas", "2027-01-05"], ["ligar terça", "2026-12-29"], ["voltar a falar na sexta-feira", "2026-12-25"], ["ligar dia 10", "2027-01-10"], ["ligar dia 5 de março", "2027-03-05"], ["retornar 28/12", "2026-12-28"], ["ligar em um mês", "2027-01-22"],
    ["comprou dia 10 e gostou", ""], ["ele recebeu ontem", ""], ["ligar dia 31 de fevereiro", ""], ["ligar 01/01/2020", ""], ["", ""]])("%s", (t, d) => expect(spokenDate(t, now)).toBe(d));
});
it("TV: regra oficial de faturamento, mesma nota conta uma vez", () => {
  const s = (id: string, order: string, day: string, v: number, seller = "Ana", x = {}) => ({ id, numero_pedido: order, data_pedido: day, vendedora: seller, valor_faturavel: v, is_faturavel: true, cidade: "Joinville", estado: "SC", empresa: "HF", ...x });
  const n = tvNumbers([s("1", "10", "2026-12-22", 100), s("2", "10-B", "2026-12-22", 50), s("3", "11", "2026-12-22", 80, "ana"), s("4", "12", "2026-12-02", 500, "Bia"), s("5", "13", "2026-11-30", 900), s("6", "14", "2026-12-22", 999, "Bia", { is_faturavel: false })], "2026-12-22");
  expect(n).toMatchObject({ today: 230, orders: 2, month: 730, monthOrders: 3, usual: null, best: { day: "2026-12-02", value: 500 } }); expect(n.rank.map((r) => [r.name, r.today])).toEqual([["Ana", 230], ["Bia", 0]]);
});
