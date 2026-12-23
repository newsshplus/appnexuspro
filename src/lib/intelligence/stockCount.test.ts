import { describe, expect, it } from "vitest";
import { ask, justSold, markFixed, meaning, NO_COUNT, pickToCount, record, summary, type Sold, type StockItem } from "./stockCount";

const now = "2026-12-20", at = (ago: number) => new Date(Date.parse(`${now}T00:00:00Z`) - ago * 864e5).toISOString().slice(0, 10);
const item = (sku: string, qty: number, unit = 10): StockItem => ({ sku, name: sku, image: "", qty, unit, byCost: true });
const every = (sku: string, from: number, to: number, step: number): Sold[] => { const o: Sold[] = []; for (let d = from; d >= to; d -= step) o.push({ sku, date: at(d), qty: 1 }); return o; };

describe("o que contar", () => {
  const sales = [...every("PAROU", 120, 30, 3), ...every("NORMAL", 120, 0, 3), ...every("LENTO", 170, 50, 30), ...every("ZERO", 60, 2, 10)];
  it("põe na frente quem tem sinal de saldo errado", () => {
    const l = pickToCount([item("NORMAL", 50), item("PAROU", 5), item("LENTO", 5), item("ZERO", 0), item("NEG", -2), item("VAZIO", 0), item("NUNCA", 3)], sales, NO_COUNT, now);
    expect(l.map((x) => x.sku)).toEqual(["NEG", "PAROU", "ZERO", "NUNCA", "NORMAL", "LENTO"]); expect(l[1].why).toContain("a cada 3 dias e não vende há 30");
  });
  it("não acusa silêncio quando as vendas é que estão atrasadas", () => { const l = pickToCount([item("PAROU", 5)], every("PAROU", 120, 30, 3), NO_COUNT, now); expect(l[0].why).toContain("Nunca foi contado"); });
  it("descansa quem foi contado; diferença volta antes", () => {
    const log = [{ s: "A", d: at(60), q: 5, c: 5, u: 1 }, { s: "B", d: at(60), q: 5, c: 3, u: 1 }, { s: "C", d: at(10), q: 5, c: 3, u: 1 }];
    expect(pickToCount([item("A", 5), item("B", 3), item("C", 3)], every("A", 60, 0, 1), { log, asked: [] }, now).map((x) => x.sku)).toEqual(["B"]);
  });
  it("pedido de contagem passa na frente, e sai da lista ao contar", () => {
    const b = ask({ log: [{ s: "A", d: at(1), q: 5, c: 5, u: 1 }], asked: [] }, [{ s: "A", d: now, why: "Faltam 8 do NORTE 2" }]);
    expect(pickToCount([item("A", 5)], [], b, now)[0].why).toBe("Faltam 8 do NORTE 2"); expect(record(b, { s: "A", d: now, q: 5, c: 4, u: 1 }).asked).toEqual([]);
  });
});

it("explica a sobra que pode ser pedido por sair", () => {
  expect(justSold(every("A", 10, 0, 2), "A", now)).toBe(3); expect(meaning(5, 7, 3)).toContain("ainda não saíram"); expect(meaning(5, 9, 3)).toBe("Sobram 4."); expect(meaning(5, 2, 3)).toBe("Faltam 3."); expect(meaning(5, 5, 3)).toBe("Bateu.");
});

it("resume em dinheiro e diz o saldo certo de hoje", () => {
  const book = { asked: [], log: [{ s: "A", d: at(10), q: 10, c: 7, u: 20, w: "Avaria" }, { s: "B", d: at(10), q: 1, c: 3, u: 5 }, { s: "C", d: at(10), q: 4, c: 4, u: 5 }, { s: "D", d: at(200), q: 4, c: 1, u: 5 }] }, sales = every("A", 11, 9, 1);
  const s = summary(book, sales, new Map([["A", 9], ["B", 3], ["D", 4]]), now);
  expect(s).toMatchObject({ counted: 3, right: 1, lack: 60, extra: 10, causes: [{ name: "Avaria", value: 60, items: 1 }] });
  expect(s.fixes.map((f) => [f.s, f.now])).toEqual([["A", 6], ["D", 1]]); // B já está certo no sistema
  expect(summary(markFixed(book, "A", at(10)), sales, new Map([["D", 1]]), now).fixes).toEqual([{ s: "B", d: at(10), q: 1, c: 3, u: 5, now: 3 }]);
});
