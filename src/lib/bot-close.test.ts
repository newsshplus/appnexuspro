import { describe, expect, it } from "vitest";
import { asksFreeFreight, asksFreight, FREIGHT_NOTE, freightText, guardFacts, siblingText, skuToFollow, wantsCheckout, wantsVoltage, withoutVoltage } from "../../supabase/functions/_shared/bot-close";
import { parseOffer } from "../../supabase/functions/_shared/bot-pick";
import { paymentText } from "../../supabase/functions/_shared/bot-price";

const P = { sku: "100", name: "Furadeira Bosch GSB 13", inStock: true as boolean | null }, link = "https://www.loja.com.br/furadeira.html";
const g = (t: string, o = {}) => guardFacts(t, { products: [P], links: [link], ...o });

describe("fechamento e conferência", () => {
  it("resposta certa passa igual", () => {
    for (const t of [`Aqui está: ${link}`, "Temos em estoque! Quantas unidades você precisa?", "Quer 2 unidades?", "Não prometo entrega em 2 dias, o site calcula.", "Assim que chegar eu te aviso.", "São 3 unidades no seu carrinho."]) expect(g(t), t).toEqual({ reply: t, fixed: [] });
    expect(g("Garantia de 12 meses.", { known: ["Garantia de 12 meses"] }).fixed).toEqual([]); expect(g("Garantia de 12 meses.").fixed).toEqual(["garantia"]);
    expect(g("Entregamos em 3 dias em Joinville.", { known: ["Em Joinville entregamos em 3 dias."] }).fixed).toEqual([]);
  });
  it("tira o que a IA inventou", () => {
    expect(g("Temos sim a furadeira!\nVeja: https://loja.com.br/inventado").reply).not.toContain("inventado");
    expect(g("Temos 37 unidades em estoque. Quer separar?").reply).toBe("Temos em estoque. Quer separar?"); expect(g("Restam apenas 3 unidades dessa furadeira.").reply).toBe("Restam poucas unidades dessa furadeira.");
    const d = g("A furadeira é ótima para concreto. A entrega chega em 5 dias úteis. Posso separar?").reply!; expect(d).not.toContain("5 dias"); expect(d).toContain(FREIGHT_NOTE); expect(d).toContain("Posso separar?");
    expect(g("Temos frete grátis para todo o Brasil!").reply).toBe(FREIGHT_NOTE);
    expect(g("Temos em estoque, pronta entrega!", { products: [{ ...P, inStock: false }] }).reply).toContain("está sem estoque no momento");
    expect(g("Seu CPF é 123.456.789-00.").reply).toBeNull(); expect(g("Uso o e-mail a@b.com?", { customer: ["a@b.com"] }).fixed).toEqual([]);
  });
  it("frete", () => {
    for (const t of ["quanto fica o frete para 89200-000?", "vocês entregam em Joinville?", "qual o prazo de entrega?", "qual o valor do frete?", "em quantos dias chega?"]) expect(asksFreight(t), t).toBe(true);
    for (const t of ["meu pedido não chegou", "quanto custa a furadeira com frete?", "tem furadeira?", "qual o prazo de entrega do meu pedido?"]) expect(asksFreight(t), t).toBe(false);
    expect(freightText({ link })).toContain(link);
    for (const t of ["tem frete grátis?", "o frete é grátis?", "vocês mandam sem cobrar frete?", "frete gratuito para Joinville?"]) expect(asksFreeFreight(t), t).toBe(true);
    for (const t of ["qual o frete?", "tem furadeira?"]) expect(asksFreeFreight(t), t).toBe(false);
    expect(freightText({ link, free: true })).toMatch(/^Não temos frete grátis/);
    expect(g("Temos frete grátis hoje! Quer aproveitar?", { known: ["frete grátis"] }).reply).not.toContain("grátis");
    expect(g("Não temos frete grátis, o site calcula.").fixed).toEqual([]);
  });
  it("voltagem", () => {
    expect(wantsVoltage("não, preciso em 110v")).toBe("110"); expect(wantsVoltage("tem em 220?")).toBe("220"); expect(wantsVoltage("tem serra 110v?")).toBeNull(); expect(wantsVoltage("110 ou 220?")).toBeNull();
    expect(withoutVoltage("Serra Mármore 1300W 220V")).toBe("Serra Mármore 1300W"); expect(parseOffer(siblingText({ sku: "7", name: "Serra 127V", price: 10 }, 2))).toEqual([{ sku: "7", quantity: 2 }]);
  });
  it("fechar", () => {
    const q = "🛒 Seu carrinho\n\nQuer acrescentar mais algum produto ou posso montar o pedido?", s = "Seu carrinho fica em R$ 10\n\nQuer que eu siga com o pedido?";
    for (const t of ["pode montar", "pode montar o pedido", "só isso", "não, só isso", "pode fechar", "pode", "finaliza a compra"]) expect(wantsCheckout(t, q), t).toBe(true);
    for (const t of ["sim", "quero", "sim, coloca mais um", "não", "pode montar depois", "posso montar?"]) expect(wantsCheckout(t, q), t).toBe(false);
    expect(wantsCheckout("sim", s)).toBe(true); expect(wantsCheckout("sim", "Como vai usar?")).toBe(false); expect(wantsCheckout("a@b.com", "Para montar seu pedido, me informe o e-mail do seu cadastro", true)).toBe(true);
    expect(skuToFollow(paymentText("Serra (SKU 9)", 10))).toEqual([{ sku: "9", quantity: 1 }]); expect(skuToFollow(s)).toEqual([]);
  });
});
