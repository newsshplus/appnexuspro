import { describe, expect, it } from "vitest";
import { cashFlow, chinaDue, NO_CASH, payMix, type ChinaRow } from "./cashFlow";
import { beforeAfter, entryResult, priceResult, testCandidates, type Event } from "./measure";
import { preSale } from "./preSale";
import { NO_COSTS, payGroup, realProfit, type ProfitOrder } from "./realProfit";

const DAY = 86_400_000, day = (s: string, n: number) => new Date(Date.parse(s) + n * DAY).toISOString().slice(0, 10);
const order = (o: Partial<ProfitOrder> = {}): ProfitOrder => ({ increment_id: "000012", customer_name: "Ana", customer_email: null, customer_phone: null, order_date: "2026-12-01", subtotal: 200, discount_amount: 20, shipping_amount: 20, payment_method: "pix", shipping_method: null, source_platform: "Site", magento_order_items: [{ sku: "A", qty_ordered: 2, row_total: 200, base_cost: 50 }], ...o });
describe("lucro real", () => {
  it("desconta todos os custos informados", () => {
    const v = realProfit([order()], new Map([["12", 35]]), new Map(), { tax: 10, commission: 5, packing: 3, fees: { Pix: { pct: 1, fixed: 0.5 } } }), r = v.rows[0];
    // 180 de produto + 20 de frete − 35 de frete − 100 de custo − 20 de imposto − 2,50 de taxa − 9 de comissão − 3 de embalagem
    expect(r.profit).toBeCloseTo(30.5); expect(r.pct).toBeCloseTo(16.944, 2); expect(v.missing).toEqual([]); expect(v.missingFee).toEqual([]); expect(v.realFreight).toBe(1);
  });
  it("sem custo fica fora; sem taxa avisa; prejuízo aparece", () => {
    const v = realProfit([order(), order({ increment_id: "2", magento_order_items: [{ sku: "B", qty_ordered: 1, row_total: 200, base_cost: 0 }] }), order({ increment_id: "3", magento_order_items: [{ sku: "C", qty_ordered: 1, row_total: 200, base_cost: 0 }] })], new Map(), new Map([["C", 200]]), NO_COSTS);
    expect(v.rows.length).toBe(2); expect(v.noCost).toBe(1); expect(v.missingFee).toEqual(["Pix"]); expect(v.missing.length).toBe(3); expect(v.losses.map((l) => [l.ref, l.profit])).toEqual([["3", -20]]); expect(v.lost).toBe(20);
  });
  it("forma de receber", () => { expect([payGroup("Mercado Livre", "pix"), payGroup("Site", "PIX"), payGroup("", "Cartão 10x"), payGroup("Site", "mundipagg_creditcard"), payGroup("", null)]).toEqual(["Mercado Livre", "Pix", "Cartão", "Cartão", "Outros"]); });
});

const cr = (o: Partial<ChinaRow>): ChinaRow => ({ numero: "1", fornecedor: "ABC", status: "", estadoPedido: "", valorTotalUsd: 1000, pag30Status: "10/10/2026", pag30Valor: 300, pag70Status: "", pag70Valor: null, freteUsd: null, embarqueChina: "", previsaoNavio: "", chegadaGalpao: "", ...o });
describe("caixa", () => {
  it("pagamentos da China em aberto", () => {
    const d = (o: Partial<ChinaRow>) => chinaDue([cr(o)], "2026-12-22").map((x) => [x.usd, x.date]);
    expect(d({})).toEqual([[700, null]]); expect(d({ pag70Status: "01/12/2026", pag70Valor: 700 })).toEqual([]); expect(d({ pag70Status: "05/01/2027", pag70Valor: 700 })).toEqual([[700, "2027-01-05"]]);
    expect(d({ pag70Status: "A pagar", pag70Valor: 700, embarqueChina: "10/01/2027", previsaoNavio: "20/02/2027", freteUsd: 90 })).toEqual([[700, "2027-01-10"], [90, "2027-02-20"]]);
    expect(d({ chegadaGalpao: "01/12/2026" })).toEqual([]); expect(d({ pag70Status: "pago" })).toEqual([]); expect(d({ status: "Cancelado" })).toEqual([]);
  });
  it("saldo final fecha com entradas e saídas, e conta mensal entra uma vez por mês", () => {
    const now = new Date("2026-12-22T12:00:00"), daily = Array.from({ length: 900 }, (_, i) => ({ date: day("2026-12-21", -i), value: 1000 }));
    const base = { daily, mix: [{ group: "Pix", share: 1 }], tax: null, fees: {}, china: [], now };
    const v = cashFlow({ ...base, config: { ...NO_CASH, balance: 5000, bills: [{ id: "a", name: "Aluguel", value: 2000, date: "2026-12-31", monthly: true }] } })!;
    expect(v.weeks.length).toBe(13); expect(v.weeks[12].end).toBeCloseTo(5000 + v.totalIn - v.totalOut); expect(v.totalOut).toBe(6000); expect(v.totalIn).toBeGreaterThan(80_000); expect(v.totalIn).toBeLessThan(100_000); expect(v.negative).toBeNull();
    const w = cashFlow({ ...base, config: { ...NO_CASH, balance: 100, fx: 5, delays: { Pix: 30 } }, china: [{ name: "x", usd: 9000, date: null }] })!; expect(w.undated).toBe(45_000); expect(w.negative).toBe("2026-12-29"); expect(w.prudent.value).toBeLessThanOrEqual(w.low.value);
    expect(cashFlow({ ...base, config: NO_CASH, fees: { Pix: { pct: 10, fixed: null } } })!.totalIn).toBeCloseTo(cashFlow({ ...base, config: NO_CASH })!.totalIn * 0.9);
  });
  it("mistura de pagamentos só com venda faturada", () => { const s = (forma_pagto: string, v: number, status_class = "faturada") => ({ data_pedido: "2026-12-01", canal: "Site", forma_pagto, status_class, valor_sem_frete: v }); expect(payMix([s("PIX", 75), s("Boleto", 25), s("PIX", 999, "cancelada")], "2026-11-01")).toEqual([{ group: "Pix", share: 0.75 }, { group: "Boleto", share: 0.25 }]); });
});

const start = "2026-10-01", run = (before: number, after: number, n = 30): Event[] => Array.from({ length: 400 }, (_, i) => day("2026-10-30", -i)).flatMap((d) => Array.from({ length: d >= start && d < day(start, n) ? after : before }, () => ({ date: d, value: 1 })));
describe("antes e depois", () => {
  it("desconta o movimento da loja", () => { const e = beforeAfter(run(2, 4), run(10, 20), start, 30, "2026-10-30")!; expect(e.before).toBe(60); expect(e.after).toBe(120); expect(e.effect).toBeCloseTo(0); expect(e.low).toBeLessThan(1); expect(e.high).toBeGreaterThan(1); });
  it("ganho real passa da dúvida, período parcial usa janelas iguais", () => { const e = beforeAfter(run(4, 8), run(10, 10), start, 60, "2026-10-20")!; expect(e.days).toBe(20); expect(e.before).toBe(80); expect(e.low).toBeGreaterThan(1); });
  it("futuro ou sem histórico não mede", () => { expect(beforeAfter(run(2, 2), null, "2026-12-01", 30, "2026-10-30")).toBeNull(); expect(beforeAfter(run(2, 2).filter((r) => r.date >= start), null, start, 30, "2026-10-30")).toBeNull(); });
  it("decisão por canal", () => { const s = [...run(4, 8).map((r) => ({ ...r, channel: "Site" })), ...run(10, 10).map((r) => ({ ...r, channel: "Loja" }))]; const e = entryResult({ id: "", title: "", why: "", date: start, scope: "canal", target: "Site", expected: null }, 30, s, [], "2026-10-30")!; expect(e.corrected).toBe("loja"); expect(e.effect).toBeCloseTo(120); });
});
describe("teste de preço", () => {
  const sold = (before: number, after: number, price: number) => [...run(before, after).map((r) => ({ sku: "A", descricao: "Mesa", data_pedido: r.date, quantidade: 1, valor_faturavel: r.date >= start ? price : 100 })), ...run(20, 20).map((r) => ({ sku: "B", descricao: "Cadeira", data_pedido: r.date, quantidade: 1, valor_faturavel: 50 }))];
  const t = { id: "1", sku: "A", name: "Mesa", from: 100, to: 120, cost: 80, start, days: 30 };
  it("decide pelo lucro, não pela venda", () => { const r = priceResult(t, sold(10, 9, 120), "2026-10-30")!; expect(r.verdict).toBe("vale"); expect(r.profitBefore).toBeCloseTo(200); expect(r.profitNow).toBeCloseTo(360); expect(r.elasticity).toBeCloseTo(-0.5); expect(priceResult({ ...t, to: 105 }, sold(10, 4, 105), "2026-10-30")!.verdict).toBe("nao"); });
  it("não conclui cedo, sem custo ou com o preço antigo ainda valendo", () => { expect(priceResult(t, sold(10, 9, 120), "2026-10-05")!.verdict).toBe("cedo"); expect(priceResult({ ...t, cost: null }, sold(10, 9, 120), "2026-10-30")!.verdict).toBe("sem_custo"); expect(priceResult(t, sold(10, 9, 100), "2026-10-30")).toMatchObject({ applied: false, verdict: "cedo" }); });
  it("candidatos vendem o bastante", () => { const c = testCandidates([...sold(1, 1, 100), { sku: "C", descricao: "Raro", data_pedido: "2026-10-10", quantidade: 1, valor_faturavel: 10 }], "2026-10-30"); expect(c.map((x) => [x.sku, x.days])).toEqual([["B", 14], ["A", 60]]); });
});
it("pré-venda desconta reserva, espera e folga, e ordena pela falta", () => {
  const now = Date.parse("2026-12-22T12:00:00Z"), eta = (n: number) => new Date(now + n * DAY), p = (sku: string, stock: number, coming: { eta: Date | null; qty: number }[]) => ({ sku, name: sku, stock, price: 100, priceVista: 90, coming }), f = (sku: string) => [sku, { sku, name: sku, family: "", daily: Array(180).fill(1), d30: 30, d60: 60, d90: 90, last90: 90 }] as const;
  const l = preSale([p("CHEIO", 500, [{ eta: eta(20), qty: 1000 }]), p("FALTA", 10, [{ eta: eta(20), qty: 100 }, { eta: eta(90), qty: 500 }]), p("SEMDATA", 0, [{ eta: null, qty: 5 }]), p("VELHO", 0, [{ eta: eta(-60), qty: 5 }])], new Map([f("CHEIO"), f("FALTA")]), new Map([["FALTA", 5]]), { FALTA: 15 }, 30, 10, now);
  expect(l.map((i) => i.sku)).toEqual(["FALTA", "CHEIO"]); expect(l[0]).toMatchObject({ coming: 100, free: 50, value: 4500, wait: 5, reserved: 15 }); expect(l[0].gapDays).toBeGreaterThan(18); expect(l[1].gapDays).toBe(0);
});
