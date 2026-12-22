import { describe, expect, it } from "vitest";
import { askedParts, asksBetter, betterThan, partsText } from "../../supabase/functions/_shared/bot-product";
import { asksDiscount } from "../../supabase/functions/_shared/bot-sale";
import { helpAnswer, missingFact } from "../../supabase/functions/_shared/bot-help";

const p = (sku: string, name: string, extra = {}) => ({ sku, name, price: 100, inStock: true as boolean | null, details: "", ...extra });
describe("opções, perguntas juntas, desconto e dado não cadastrado", () => {
  it("mais potente e outro modelo", () => {
    expect(asksBetter("tem um mais potente?")).toBe("power"); expect(asksBetter("tem outro modelo?")).toBe("other");
    for (const t of ["tem furadeira mais potente?", "tem melhor preço?", "tem outra cor?"]) expect(asksBetter(t), t).toBeNull();
    const base = p("1", "Furadeira 500W 220V"), all = [p("2", "Furadeira 700W 220V"), p("3", "Furadeira 700W 127V"), p("4", "Furadeira 400W"), p("5", "Broca 900W"), p("6", "Furadeira Y", { details: "Potência: 850 W" })];
    expect(betterThan(base, all, "power").map((x) => x.sku)).toEqual(["2", "6"]); expect(betterThan(p("9", "Furadeira"), all, "power")).toEqual([]);
  });
  it("duas perguntas numa mensagem", () => {
    const item = p("1", "Furadeira X 220V", { details: "Garantia: 6 meses" });
    expect(partsText(item, askedParts("tem em estoque e qual a garantia?")!)).toBe("Sobre *Furadeira X 220V* (SKU 1):\n\n• Está em estoque ✅\n• Garantia: 6 meses\n\nQuer que eu coloque 1 no seu carrinho?");
    expect(partsText(item, askedParts("qual o peso? e qual a voltagem?")!)).toBeNull();
    for (const t of ["tem em estoque?", "tem em estoque e serve para concreto?", "quero 2 e uma broca"]) expect(askedParts(t), t).toBeNull();
  });
  it("desconto", () => {
    expect(asksDiscount("me ve um desconto ai")).toEqual({ offer: null }); expect(asksDiscount("dá pra fazer 280 à vista?")).toEqual({ offer: 280 }); expect(asksDiscount("fecho por R$ 1.250,50")).toEqual({ offer: 1250.5 });
    for (const t of ["levo 20", "faz 10 unidades", "faz 30 dias"]) expect(asksDiscount(t), t).toBeNull();
  });
  it("dado da loja", () => {
    for (const t of ["onde vocês ficam?", "tem loja física?", "posso retirar na loja?", "qual instagram de vocês?", "qual cnpj da loja?"]) expect(missingFact(t, "Seja educado."), t).toBeTruthy();
    expect(missingFact("onde vocês ficam?", "Estamos na Rua X, 10")).toBeNull(); expect(missingFact("vi no instagram a furadeira", "")).toBeNull(); expect(missingFact("tem furadeira?", "")).toBeNull();
    for (const t of ["aceita débito?", "posso pagar com dois cartões?", "aceita dinheiro?"]) expect(helpAnswer(t, { bot: [""], remind: true })?.kind, t).toBe("other_payment");
    expect(helpAnswer("aceita cartão?", { bot: [""], remind: true })).toBeNull();
  });
});
