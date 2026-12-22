import { describe, expect, it } from "vitest";
import { asksCheaper, asksPhoto, asksStock, asksWhichVoltage, cheaperText, cheaperThan, pickedMany, shownSkus, stockText, voltageText } from "../../supabase/functions/_shared/bot-product";
import { parseOffer } from "../../supabase/functions/_shared/bot-pick";

const all = (f: (t: string) => unknown, yes: string[], no: string[]) => { for (const t of yes) expect(!!f(t), t).toBe(true); for (const t of no) expect(!!f(t), t).toBe(false); };
const P = { sku: "1", name: "Furadeira X 220V", price: 300, inStock: true };

describe("perguntas sobre o produto em conversa", () => {
  it("mais barato", () => {
    all(asksCheaper, ["tem mais barato?", "tem outro mais em conta?", "achei muito caro", "tá caro", "teria algum modelo mais barato?"], ["faz mais barato?", "furadeira mais barata", "o frete é muito caro", "qual a serra mais barata?"]);
    const o = (sku: string, name: string, price: number, inStock = true) => ({ sku, name, price, inStock });
    expect(cheaperThan(P, [o("2", "Furadeira Y", 180), o("3", "Furadeira Z 110V", 150), o("4", "Broca", 100), o("5", "Furadeira mini", 10), o("6", "Furadeira W 220V", 250), o("7", "Furadeira K", 200, false), P]).map((p) => p.sku)).toEqual(["6", "2"]);
    expect(parseOffer(cheaperText(P, []))).toEqual([{ sku: "1", quantity: 1 }]);
  });
  it("estoque", () => {
    all(asksStock, ["tem em estoque?", "tem disponível?", "tem a pronta entrega?", "quantas vocês têm?", "vocês têm 5 unidades?"], ["tem furadeira em estoque?", "tem furadeira?", "quando chega no estoque?", "tem 220v?", "tem 5?"]);
    expect(asksStock("tem 10 em estoque?")).toEqual({ quantity: 10 }); expect(asksStock("tem em estoque?")).toEqual({ quantity: null });
    expect(parseOffer(stockText(P, 3))).toEqual([{ sku: "1", quantity: 3 }]);
  });
  it("foto e link", () => all(asksPhoto, ["manda foto", "tem foto?", "me manda o link", "pode mandar uma foto por favor", "quero ver a foto do produto"], ["manda o link de pagamento", "vou mandar a foto", "não abriu o link", "foto da furadeira makita", "segue a foto"]));
  it("voltagem", () => {
    all(asksWhichVoltage, ["é bivolt?", "qual a voltagem?", "é 110 ou 220?", "funciona em 220v?"], ["tem furadeira bivolt?", "preciso em 110v", "qual o preço?"]);
    expect(voltageText(P)).toContain("*220V*"); expect(parseOffer(voltageText(P))).toHaveLength(1); expect(voltageText({ ...P, name: "Serra bivolt" })).toContain("bivolt"); expect(voltageText({ ...P, name: "Serra" })).toBeNull();
  });
  it("quero os dois", () => {
    expect(pickedMany("quero os dois", 2)).toEqual([0, 1]); expect(pickedMany("quero o primeiro e o terceiro", 3)).toEqual([0, 2]); expect(pickedMany("vou levar as três", 3)).toEqual([0, 1, 2]);
    for (const t of ["quero os dois", "quero ver os três", "quero o segundo", "qual a diferença entre os três?", "não quero os três"]) expect(pickedMany(t, 3), t).toBeNull();
    expect(shownSkus("• A (SKU 1)\n• B (SKU 2)")).toEqual(["1", "2"]); expect(shownSkus("🛒 Seu carrinho:\n• A (SKU 1)")).toEqual([]);
  });
});
