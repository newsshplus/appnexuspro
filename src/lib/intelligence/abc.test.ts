import { describe, expect, it } from "vitest";
import { buildAbc } from "./abc";

describe("buildAbc", () => {
  const cur = [{ sku: "A1", quantidade: 80 }, { sku: "B1", quantidade: 15 }, { sku: "C1", quantidade: 5 }];
  it("classifica por participação acumulada", () => {
    const r = buildAbc(cur, [], new Map(), new Map(), 30);
    expect(r.map((x) => x.cls)).toEqual(["A", "B", "C"]);
  });
  it("marca item A em queda e estoque curto", () => {
    const r = buildAbc(cur, [{ sku: "A1", quantidade: 200 }], new Map([["A1", 10]]), new Map(), 30);
    expect(r[0].flags).toContain("Item A em queda");
    expect(r[0].flags).toContain("Estoque curto (< 15 dias)");
  });
  it("ignora SKUs sem venda", () => {
    expect(buildAbc([{ sku: "X", quantidade: 0 }], [], new Map(), new Map(), 30)).toEqual([]);
  });
});
