import { describe, expect, it } from "vitest";
import { withCustomerKeys } from "@/lib/customer-segments";
import { creditBase, proofOf, salesOf, type BaseRow } from "./creditBase";
import { creditLimits } from "./creditLimit";

const now = new Date("2026-12-22T12:00:00Z"), ago = (n: number) => new Date(now.getTime() - n * 864e5).toISOString().slice(0, 10);
const row = (o: Partial<BaseRow>): BaseRow => ({ key: "", name: "Alfa Ferragens Ltda", email: "", phone: "", date: ago(10), value: 1000, order: "1", state: "SC", kind: "PJ", ...o });

describe("base do crédito", () => {
  it("não soma empresas diferentes que usam o e-mail ou o telefone da loja", () => {
    const names = ["Alfa Ferragens Ltda", "Beta Agro Ltda", "Gama Obras ME", "Delta Motores SA", "Zeta Piscinas Ltda"];
    const rows = names.flatMap((name, i) => Array.from({ length: 4 }, (_, j) => row({ name, email: "vendas@loja.com", phone: "4733334444", date: ago(20 + j * 80), order: `${i}${j}` })));
    const { buyers } = creditBase(withCustomerKeys(rows as any) as BaseRow[], now), list = creditLimits(buyers.flatMap((b) => b.rows), [], {}, String, now);
    expect(buyers).toHaveLength(5); expect(list.map((r) => r.year)).toEqual([4000, 4000, 4000, 4000, 4000]);
    expect(new Set((withCustomerKeys(rows as any) as BaseRow[]).map((r) => r.key)).size).toBe(5);
  });
  it("deixa fora marketplace, pessoa física, tipo desconhecido e nome genérico, e conta quantos", () => {
    const b = creditBase([row({}), row({ order: "2", origin: "Mercado Livre Site" }), row({ order: "3", name: "Ana Souza Lima", kind: "PF" }), row({ order: "4", name: "Joao Pereira", kind: "" }), row({ order: "5", name: "Consumidor Final" }), row({ order: "6", name: "12345" })], now);
    expect(b.buyers).toHaveLength(1); expect(b.left).toEqual({ market: 1, pf: 1, unknown: 1, noName: 2, repeated: 0 });
  });
  it("nota gravada duas vezes conta uma; produtos diferentes da mesma nota somam", () => {
    const l = (line: string, order: string, value: number) => ({ ...row({ order, value }), line });
    const b = creditBase([l("A", "77", 100), l("A", "77-A", 100), l("B", "77-B", 50)], now);
    expect(b.left.repeated).toBe(1); expect(proofOf(b.buyers[0].rows, 365, now)).toEqual([expect.objectContaining({ order: "77", value: 150 })]);
  });
  it("a soma das notas mostradas é igual ao total de 12 meses", () => {
    const b = creditBase([5, 100, 200, 300, 364, 365, 400].map((d, i) => row({ date: ago(d), order: String(i), value: 100 + i })), now), r = creditLimits(b.buyers[0].rows, [], {}, String, now)[0];
    expect(proofOf(b.buyers[0].rows, 365, now).reduce((a, p) => a + p.value, 0)).toBe(r.year);
  });
  it("empresa consultada: mesma razão social e estado; fantasia só na mesma cidade", () => {
    const f = salesOf([row({}), row({ order: "2", state: "SP" }), row({ order: "3", name: "Casa das Ferramentas", city: "Joinville" }), row({ order: "4", name: "Casa das Ferramentas", city: "Lages" })], { legal: "ALFA FERRAGENS LTDA", trade: "Casa das Ferramentas", state: "SC", city: "Joinville" });
    expect(f.rows.map((r) => r.order)).toEqual(["1", "3"]); expect(f.elsewhere).toEqual([{ state: "SP", value: 1000 }]);
  });
});
