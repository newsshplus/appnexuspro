import { expect, it } from "vitest";
import { checkText, checkup } from "./checkup";
import type { CancelSale } from "./cancellations";
import { bulkBuyers, nextWeeks, replaceTime, speedEffect, troubled } from "./lot10";

const now = new Date("2026-12-23T15:00:00Z"), T = now.getTime(), ago = (n: number) => new Date(T - n * 86400_000).toISOString(), day = (n: number) => ago(n).slice(0, 10);
const buy = (key: string, n: number, o: object = {}) => ({ key, name: key, phone: "", email: `${key}@x.com`, date: day(n), value: 100, seller: "Ana", ...o });
const item = (who: string, descricao: string, n: number, quantidade = 1) => ({ sku: descricao, descricao, cliente: who, customer_email: `${who}@x.com`, customer_phone: null, valor_faturavel: 50 * quantidade, quantidade, data_pedido: day(n) });
it("demora conta só até uma pessoa responder", () => {
  const start = Date.parse("2026-11-04T13:00:00Z"), at = (m: number) => new Date(start + m * 60000).toISOString(), one = (id: string, wait: number | null) => [{ conversation_id: id, direction: "in" as const, created_at: at(0), sent_by: null }, { conversation_id: id, direction: "out" as const, created_at: at(0.1), sent_by: null }, ...(wait === null ? [] : [{ conversation_id: id, direction: "out" as const, created_at: at(wait), sent_by: "u" }])];
  const ids = Array.from({ length: 60 }, (_, i) => i), r = speedEffect(ids.flatMap((i) => one(`c${i}`, i < 25 ? 3 : i < 50 ? 120 : null)), [], ids.filter((i) => i < 15 || i === 30).map((i) => ({ whatsapp_conversation_id: `c${i}`, customer_phone: null, created_at: at(500), status: "paid", total_value: 1 })), T - 120 * 86400_000, T);
  expect(r).toMatchObject({ total: 60, fast: 60, slow: 4, sure: true, none: { n: 10, rate: null } }); expect(r.bands.map((b) => b.n)).toEqual([25, 0, 0, 25, 0]);
});
it("cliente que teve problema e não voltou", () => {
  let id = 0; const s = (nome_cliente: string, n: number, status_class: string, o: Partial<CancelSale> = {}) => ({ id: String(id++), numero_pedido: `N${id}`, data_pedido: day(n), nome_cliente, cliente: null, canal: "Site", categoria: null, forma_pagto: null, vendedora: "Ana", status_class, valor_sem_frete: 100, requisicao_parceiro: null, observacoes: null, ...o }) as CancelSale;
  const r = troubled([s("Zé", 200, "faturada"), s("Zé", 40, "devolvida"), s("Voltou", 200, "faturada"), s("Voltou", 40, "cancelada"), s("Voltou", 10, "faturada"), s("Refez", 200, "faturada"), s("Refez", 40, "cancelada"), s("Refez", 41, "faturada"), s("Novo", 40, "cancelada"), s("Loja", 200, "faturada", { canal: "Mercado Livre" }), s("Loja", 40, "devolvida", { canal: "Mercado Livre" })], [buy("zé", 200)], now);
  expect(r.list.map((t) => [t.person.name, t.kind, t.person.email])).toEqual([["Zé", "devolvida", "zé@x.com"]]); expect(r.back).toBeNull();
});
it("quantidade fora do normal do produto", () => {
  const rows = [...Array.from({ length: 10 }, (_, i) => item(`c${i}`, "Luva", 100)), item("obra", "Luva", 60, 12), item("agora", "Luva", 5, 12)];
  expect(bulkBuyers(rows, [], false, now).map((b) => [b.person.name, b.qty, b.usual])).toEqual([["obra", 12, 1]]); expect(bulkBuyers(rows, [], true, now)).toEqual([]);
});
it("prazo de troca vem de quem comprou de novo, com a taxa real", () => {
  const rows = [...Array.from({ length: 20 }, (_, i) => [item(`v${i}`, "Bateria", 600), item(`v${i}`, "Bateria", 600 - 180 - i)]).flat(), ...Array.from({ length: 20 }, (_, i) => item(`n${i}`, "Bateria", 650)), item("alvo", "Bateria", 190), item("cedo", "Bateria", 30)];
  const r = replaceTime(rows, [], false, now); expect(r.rules[0]).toMatchObject({ family: "bateria", from: 184, to: 194, buyers: 20, sample: 40 }); expect(r.rules[0].rate).toBeCloseTo((15 / 40) * 100); expect(r.list.map((s) => s.person.name)).toEqual(["alvo"]);
});
it("próximas semanas pelo ritmo, com a prova do passado", () => {
  const r = nextWeeks([...[80, 50, 20].map((n) => buy("mes", n)), ...[200, 150, 100].map((n) => buy("sumiu", n)), ...[10, 5].map((n) => buy("pouco", n)), ...Array.from({ length: 10 }, (_, i) => Array.from({ length: 12 }, (_, k) => buy(`fiel${i}`, 12 + k * 30))).flat()], now);
  expect(r.list.find((c) => c.person.name === "mes")).toMatchObject({ every: 30, week: 2, value: 100 }); expect(r.list.some((c) => ["sumiu", "pouco"].includes(c.person.name))).toBe(false); expect(r.hit).toBeGreaterThan(90);
});
it("conferência só leva contagens e avisa o que falta", () => {
  const g = checkup({ quotes: [], sales: { rows: [buy("Segredo", 10)], truncated: false }, items: [item("Segredo", "Luva", 3)], team: [["u", "Ana"]], crm: [], dispatch: { orders: [{ increment_id: "987654", customer_name: "Segredo", customer_email: "segredo@x.com", customer_phone: null, order_date: ago(20), status: "status_estranho", total_amount: 1, shipping_method: null, payment_method: null, source_platform: null }], freight: [], newest: "" } }, now), text = checkText(g, now);
  expect(text).not.toMatch(/segredo|987654/i); expect(text).toContain("status_estranho"); expect(text).toContain("Cancelamentos\n- Leitura: falhou"); expect(text).toContain("Conferência das análises, 23/12/2026");
});
