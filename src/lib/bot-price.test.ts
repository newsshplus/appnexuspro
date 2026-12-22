import { describe, expect, it } from "vitest";
import { asksPayment, comparedIndexes, guardPrices, paymentText, productVoltage, voltageAsk } from "../../supabase/functions/_shared/bot-price";
import { mathText, parseOffer } from "../../supabase/functions/_shared/bot-pick";

const P = { sku: "100", name: "Furadeira Bosch GSB 13", price: 300 }, Q = { sku: "300", name: "Disco de Corte", price: 1299.9, regularPrice: 1500 };
const g = (reply: string, products = [P] as any[], extra = {}) => { const r = guardPrices(reply, { products, ...extra }); return { ...r, reply: r.reply?.replace(/\u00a0/g, " ") ?? null }; };

describe("preço igual ao do site", () => {
  it("deixa passar o que está certo", () => {
    for (const t of [
      "Está por R$ 300,00 a prazo em até 10x de R$ 30,00 no cartão.\nÀ vista com 10% de desconto: R$ 270,00 no Pix/boleto.",
      "São 2 unidades: R$ 600 a prazo ou R$ 540 no Pix.", "Temos em estoque! Como vai usar?", "Em 5x de R$ 60,00 no cartão.", "Não parcelamos em 12x, só até 10x.",
      "De R$ 300,00 por R$ 270,00 no Pix.",
    ]) expect(g(t).fixed, t).toBe(false);
    expect(g("De R$ 1.500,00 por *R$ 1.299,90* a prazo, 10x de R$ 129,99, ou R$ 1.169,91 no boleto.", [Q]).fixed).toBe(false);
    expect(g("Compras acima de R$ 999 têm retirada.", [P], { known: ["acima de R$ 999"] }).fixed).toBe(false);
    expect(g("Seu carrinho dá R$ 600,00.", [], { cart: [{ quantity: 2, unit_price: 300 }] }).fixed).toBe(false);
  });
  it("corrige o que está errado", () => {
    for (const t of ["No Pix fica R$ 300,00.", "Fica R$ 270,00 no cartão.", "Está por R$ 250,00.", "Em até 12x de R$ 25,00 no cartão.", "Tem 15% de desconto no Pix.", "10x de R$ 33,00 no cartão."]) {
      const r = g(`Temos a furadeira sim!\n\n${t}\n\nPosso separar?`);
      expect(r.fixed, t).toBe(true);
      expect(r.reply, t).toContain("*R$ 300,00* a prazo, em até 10x de *R$ 30,00* no cartão, ou *R$ 270,00* no Pix ou boleto (10% de desconto)");
      expect(r.reply).toContain("Posso separar?"); expect(r.reply).not.toContain(t);
    }
    const two = g("Furadeira Bosch GSB 13: R$ 250,00\nDisco de Corte: R$ 1.299,90\nQual prefere?", [P, Q]).reply!;
    expect(two).toContain("(SKU 100): *R$ 300,00*"); expect(two).toContain("(SKU 300): *R$ 1.299,90*"); expect(two).toContain("Qual prefere?");
    expect(g("Fica R$ 45,00.", []).reply).toBeNull();
    expect(g("A instalação fica R$ 45,00.").reply).toBeNull();
    expect(g("A furadeira está por R$ 300,00.\nO frete fica R$ 45,00.").reply).not.toContain("45,00");
  });
  it("pagamento", () => {
    for (const t of ["quais as formas de pagamento?", "aceita cartão?", "parcela em quantas vezes?", "posso pagar no pix?", "como posso pagar?", "vocês parcelam?"]) expect(asksPayment(t), t).toBe(true);
    for (const t of ["aceita débito?", "posso pagar na entrega?", "já paguei no pix", "quais as formas de pagamento da furadeira?", "cartão", "pagamento do meu pedido"]) expect(asksPayment(t), t).toBe(false);
    expect(paymentText("X", 300).replace(/\u00a0/g, " ")).toContain("10x de *R$ 30,00*"); expect(paymentText("", null)).toContain("até 10x");
    expect(mathText("X", 300, 1, 5, false).replace(/\u00a0/g, " ")).toContain("Em 5x, *R$ 60,00* por parcela. Dá para fazer em até 10x de *R$ 30,00*");
  });
  it("voltagem", () => {
    expect(productVoltage("Furadeira 700W 220V")).toBe("220"); expect(productVoltage("Serra 127 V")).toBe("110"); expect(productVoltage("Serra Bivolt 110/220V")).toBe(""); expect(productVoltage("Serra 110V/220V")).toBe(""); expect(productVoltage("Disco 220mm")).toBe("");
    const p = { sku: "9", name: "Serra 220V" };
    const ask = voltageAsk(p, 2, ["quero 2"], [])!;
    expect(parseOffer(ask)).toEqual([{ sku: "9", quantity: 2 }]);
    expect(voltageAsk(p, 1, ["tem em 220?"], [])).toBeNull(); expect(voltageAsk(p, 1, ["quero"], [ask])).toBeNull();
    expect(voltageAsk(p, 1, ["preciso 110v", "quero"], [])).toContain("você falou em 110V/127V"); expect(voltageAsk({ sku: "1", name: "Martelo" }, 1, [], [])).toBeNull();
  });
  it("comparação", () => {
    expect(comparedIndexes("qual a diferença entre o primeiro e o segundo?", 3)).toEqual([0, 1]); expect(comparedIndexes("compara o 1 com o 3", 3)).toEqual([0, 2]);
    expect(comparedIndexes("qual dos dois é melhor?", 2)).toEqual([0, 1]); expect(comparedIndexes("qual dos dois é melhor?", 3)).toBeNull(); expect(comparedIndexes("qual a diferença entre eles?", 5)).toEqual([0, 1, 2]);
    for (const t of ["quero o segundo", "qual a melhor furadeira para concreto?", "qual o melhor preço?", "o segundo é melhor?"]) expect(comparedIndexes(t, 3), t).toBeNull();
  });
});
