import { describe, expect, it } from "vitest";
import { advices, boxResults, costOf, flowsOf, iso, num, okRate, payBack, proofOf, type BoxLine, type BoxSale, type ResultInput } from "./containerResult";

const today = "2026-12-20", at = (ago: number) => iso(num(today) - ago);
const line = (o: Partial<BoxLine>): BoxLine => ({ order: "DONG|1", ref: "DONG 1", supplier: "DONG", sku: "A", name: "Produto A", arrived: at(200), qty: 100, unitUsd: 10, taxedUsd: 20, rate: 5, ...o });
const every = (sku: string, from: number, to: number, qty: number, each: number): BoxSale[] => Array.from({ length: from - to + 1 }, (_, i) => ({ sku, date: at(from - i), qty, value: qty * each }));
const run = (o: Partial<ResultInput>) => boxResults({ lines: [line({})], sales: [], since: at(700), stock: new Map(), bought: [], fx: 6, price: new Map(), off: 0, today, ...o });

describe("custo usado", () => {
  it("prefere o custo registrado perto da chegada e diz de onde veio", () => {
    expect(costOf(line({}), [{ sku: "A", date: at(210), unit: 88 }, { sku: "A", date: at(600), unit: 40 }], 6)).toMatchObject({ unit: 88, from: "registrado" });
    expect(costOf(line({}), [{ sku: "A", date: at(600), unit: 40 }], 6)).toMatchObject({ unit: 100, from: "com-imposto" });
    expect(costOf(line({ taxedUsd: null, rate: null }), [], 6)).toMatchObject({ unit: 60, from: "fabrica" });
    expect(costOf(line({ taxedUsd: null, unitUsd: null }), [], 6)).toBeNull();
  });
  it("não aceita valor pago no lugar da cotação", () => { expect(okRate(3260)).toBeNull(); expect(okRate(5.42)).toBe(5.42); });
});

describe("resultado do contêiner", () => {
  it("acha o dia em que se pagou", () => {
    const [b] = run({ sales: every("A", 200, 101, 1, 200), stock: new Map([["A", 0]]) }); // custo 10.000, 200 por dia
    expect(b.cost).toBe(10000); expect(b.verdict).toBe("pago"); expect(b.paidIn).toBe(49); expect(b.profit).toBe(10000); expect(b.lines[0].lesson).toBe("repetir"); expect(b.missing).toBe(0);
  });
  it("vende primeiro o que já estava no estoque", () => {
    const [b] = run({ sales: every("A", 200, 101, 1, 200), stock: new Map([["A", 50]]) }); // havia 50 antes
    expect(b.sold).toBe(50); expect(b.lines[0].ahead).toBe(50); expect(b.lines[0].left).toBe(50); expect(b.paidIn).toBe(99);
  });
  it("separa a venda entre dois lotes do mesmo produto", () => {
    const r = run({ lines: [line({}), line({ order: "DONG|2", ref: "DONG 2", arrived: at(150) })], sales: every("A", 200, 81, 1, 200), stock: new Map([["A", 80]]) });
    expect(r.map((b) => [b.ref, b.sold])).toEqual([["DONG 2", 20], ["DONG 1", 100]]); expect(r[0].lines[0].ahead).toBe(50);
  });
  it("mostra a unidade que não foi vendida nem está no estoque", () => {
    const [b] = run({ sales: every("A", 200, 171, 1, 200), stock: new Map([["A", 60]]) });
    expect(b.missing).toBe(10); expect(b.missingValue).toBe(1000); expect(b.lines[0].left).toBe(60);
  });
  it("sem estoque lido, não inventa falta", () => { const [b] = run({ sales: every("A", 200, 171, 1, 200) }); expect(b.missing).toBe(0); expect(b.lines[0].left).toBe(70); });
  it("avisa quando não se paga nem vendendo tudo", () => { const [b] = run({ sales: every("A", 60, 41, 1, 80), stock: new Map([["A", 80]]) }); expect(b.verdict).toBe("prejuizo"); expect(b.eta).toBeNull(); expect(b.lines[0].lesson).toBe("nao"); });
  it("prevê quando falta pouco e desconta imposto e comissão", () => {
    const [b] = run({ lines: [line({ qty: 300 })], sales: every("A", 200, 1, 1, 200), stock: new Map([["A", 100]]), off: 30 });
    expect(b.revenue).toBeCloseTo(28000); expect(b.verdict).toBe("caminho"); expect(b.eta).toBe(15);
  });
  it("tira da conta a venda de produto sem custo", () => {
    const [b] = run({ lines: [line({}), line({ sku: "B", unitUsd: null, taxedUsd: null })], sales: [...every("A", 200, 191, 1, 200), ...every("B", 200, 101, 1, 900)] });
    expect(b.noCost).toBe(1); expect(b.cost).toBe(10000); expect(b.revenue).toBe(2000); expect(b.paidIn).toBeNull();
  });
  it("ignora lote de antes das vendas carregadas", () => expect(run({ since: at(100) })).toEqual([]));
});

describe("previsão de retorno", () => {
  const flows = flowsOf(every("A", 400, 201, 1, 200), 0);
  it("espera acabar o que está na frente", () => {
    expect(payBack([{ sku: "A", qty: 100, unit: 100, ahead: 0 }], flows, num(at(200))).days).toBe(50);
    expect(payBack([{ sku: "A", qty: 100, unit: 100, ahead: 30 }], flows, num(at(200))).days).toBe(80);
  });
  it("não chuta com muito produto novo", () => expect(payBack([{ sku: "A", qty: 10, unit: 100, ahead: 0 }, { sku: "Z", qty: 90, unit: 100, ahead: 0 }], flows, num(at(200)))).toMatchObject({ days: null, unknown: 0.9 }));
  it("confere a previsão com o que aconteceu, inclusive os que falharam", () => {
    const sales = [...every("A", 400, 101, 1, 200), ...every("B", 400, 201, 1, 200)], boxes = run({ lines: [line({}), line({ order: "X|1", ref: "X 1", sku: "B" })], sales, stock: new Map([["A", 0], ["B", 100]]) });
    const p = proofOf(boxes, flowsOf(sales, 0), at(700)); expect(p).toMatchObject({ tested: 2, late: 1 }); expect(p.miss).toBeLessThanOrEqual(2);
  });
});

it("dá um conselho por produto, pelo último lote", () => {
  const r = run({ lines: [line({}), line({ order: "DONG|2", ref: "DONG 2", arrived: at(150), qty: 1000 })], sales: every("A", 200, 81, 1, 200), stock: new Map([["A", 980]]) }), a = advices(r);
  expect(a).toHaveLength(1); expect(a[0]).toMatchObject({ ref: "DONG 2", lesson: "menos" });
});
