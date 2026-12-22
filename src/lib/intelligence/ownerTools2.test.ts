import { describe, expect, it } from "vitest";
import { anomalies, normalRange, type Sale } from "./anomalies";
import { dollarEffect, paidDollar } from "./dollar";
import { kits } from "./kits";
import { launches } from "./launches";
import { agendaText, sellersOf, weeklyAgenda } from "./weeklyAgenda";

const now = new Date("2026-12-22T12:00:00"), back = (n: number) => new Date(Date.parse("2026-12-22T12:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);
const sale = (n: number, v: number, x: Partial<Sale> = {}): Sale => ({ data_pedido: back(n), canal: "Site", vendedora: "Ana", status_class: "faturada", valor_sem_frete: v, ...x });
const item = (sku: string, n: number, q = 1, v = 100) => ({ sku, descricao: sku, data_pedido: back(n), quantidade: q, valor_faturavel: v * q, cliente: "x", customer_email: null, customer_phone: null });
const days = Array.from({ length: 120 }, (_, i) => i + 1);

describe("anormalidades", () => {
  const usual = days.map((d) => sale(d, 1000 + (d % 5) * 20));
  it("dia normal não gera alerta; queda e pico geram", () => {
    expect(anomalies(usual, [], new Map(), now)!.list).toEqual([]);
    const low = anomalies([sale(1, 100), ...usual.slice(1)], [], new Map(), now)!; expect(low.day).toBe(back(1)); expect(low.list.find((a) => a.id === "dia")).toMatchObject({ good: false });
    expect(anomalies([sale(1, 9000), ...usual.slice(1)], [], new Map(), now)!.list.find((a) => a.id === "dia")).toMatchObject({ good: true });
  });
  it("cancelamento alto é ruim, planilha parada é avisada e pouco histórico não conclui", () => {
    const c = [...usual, ...days.map((d) => sale(d, 10, { status_class: "cancelada" })), sale(2, 5000, { status_class: "cancelada" })]; expect(anomalies(c, [], new Map(), now)!.list.find((a) => a.kind === "devolucao")).toMatchObject({ good: false });
    expect(anomalies(usual.filter((s) => s.data_pedido < back(9)), [], new Map(), now)!.stale).toBe(10); expect(normalRange([1, 2, 3])).toBeNull(); expect(anomalies([], [], new Map(), now)).toBeNull();
  });
  it("produto: pico, preço baixo demais e estoque zerado", () => {
    const base = days.filter((d) => d > 7 && d % 3 === 0), rows = [...base.map((d) => item("PICO", d)), item("PICO", 2, 40), ...base.map((d) => item("BARATO", d)), item("BARATO", 2, 3, 50), ...days.map((d) => item("ZERO", d))];
    const ids = anomalies(usual, rows, new Map([["ZERO", 0]]), now)!.list.map((a) => a.id); expect(ids).toEqual(expect.arrayContaining(["p:PICO", "$:BARATO", "e:ZERO"])); expect(ids).not.toContain("p:ZERO"); expect(ids).not.toContain("$:PICO");
  });
});

it("pauta: só fatos da pessoa, meta sem recalcular e pergunta conforme a semana", () => {
  const sales = [...days.map((d) => sale(d, d <= 7 ? 100 : 1000)), ...days.map((d) => sale(d, 5000, { vendedora: "Bia" }))];
  const goals = [{ vendedor: "ANA ", canal: "Site", meta_valor: 20000, faturado: 5000, pct_meta: 25, tem_meta: true }, { vendedor: "Bia", canal: "Site", meta_valor: 1, faturado: 9, pct_meta: 900, tem_meta: true }];
  const a = weeklyAgenda("Ana", { sales, goals, portfolio: null, leads: [], quotes: [{ seller_name: "ana", customer_name: "Loja X", total_value: 900, created_at: back(4) }, { seller_name: "Bia", customer_name: "Outra", total_value: 5, created_at: back(1) }] }, now);
  expect(a).toMatchObject({ week: 700, before: 7000 }); expect(a.topics.map((t) => t.id)).toEqual(["semana", "meta", "orcamentos"]); expect(a.topics[0].ask).toContain("O que mudou"); expect(a.topics[1].facts[0]).toContain("faltam");
  expect(agendaText(a)).toContain("Loja X"); expect(agendaText(a)).not.toContain("Outra"); expect(sellersOf(sales, back(60))).toEqual(["Bia", "Ana"]);
});

it("dólar: só o importado muda, com a parte em reais preservada", () => {
  const rows = [{ sku: "0012", nome: "A", unidades: 10, receita: 2000, custo: 1000, fonte: "compra" }, { sku: "N", nome: "B", unidades: 1, receita: 10, custo: 5, fonte: "compra" }];
  const v = dollarEffect(rows, new Set(["12"]), 5, 6)!; expect(v.list).toHaveLength(1); expect(v.notImported).toBe(1); expect(v.list[0].newCost).toBeCloseTo(120); expect(v.list[0].keepPrice).toBeCloseTo(240); expect(v.impact).toBeCloseTo(-200);
  expect(dollarEffect(rows, new Set(["12"]), 5, 6, 0.5)!.list[0].newCost).toBeCloseTo(110); expect(dollarEffect(rows, new Set(), 0, 6)).toBeNull();
  expect(paidDollar([{ pag30Valor: 100, pag30Dolar: 5, pag70Valor: 300, pag70Dolar: 6 }, { pag30Valor: 10, pag30Dolar: 0, pag70Valor: null, pag70Dolar: null }])).toBeCloseTo(5.75);
});

it("lançamentos: compara na mesma idade e não julga cedo nem sem estoque", () => {
  const old = Array.from({ length: 20 }, (_, i) => [item(`R${i}`, 300 - i * 5, 5), item(`R${i}`, 290 - i * 5, 5)]).flat();
  const rows = [item("BASE", 700), ...old, item("BOM", 50, 20), item("BOM", 5, 9), item("RUIM", 60, 1), item("NOVO", 10, 3), item("FALTOU", 60, 1)];
  const v = launches(rows, new Map([["RUIM", 30], ["BOM", 10], ["FALTOU", 0]]), now)!, of = (s: string) => v.list.find((l) => l.sku === s);
  expect(of("BOM")).toMatchObject({ verdict: "continuar", units: 20, typical: 10 }); expect(of("BOM")!.why).toContain("repor"); expect(of("RUIM")!.verdict).toBe("parar"); expect(of("NOVO")!.verdict).toBe("cedo"); expect(of("FALTOU")!.verdict).toBe("observar"); expect(of("R0")).toBeUndefined();
  expect(launches([item("X", 20)], new Map(), now)).toBeNull();
});

it("kits: respeitam a margem mínima e dizem quantos a mais pagam o desconto", () => {
  const p = (a: string, b: string, orders = 10) => ({ a: { sku: a, name: a }, b: { sku: b, name: b }, orders, confidence: 0.5, lift: 3 }), m = (sku: string, custo: number) => ({ sku, nome: sku, unidades: 1, receita: 100, custo, fonte: "compra" });
  const k = kits([p("A", "B"), p("A", "C"), p("A", "S"), p("A", "B2", 2)], [m("A", 50), m("B", 50), m("C", 99)], new Map([["A", 7], ["B", 3]]), 10, 30);
  expect(k).toMatchObject({ noCost: 1, thin: 1 }); expect(k.list).toHaveLength(1); expect(k.list[0]).toMatchObject({ full: 200, price: 180, profit: 80, extra: 3, stock: 3 });
});
