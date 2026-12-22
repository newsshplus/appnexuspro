import { describe, expect, it } from "vitest";
import { helpAnswer } from "../../supabase/functions/_shared/bot-help";
import { asksUse, buysNow, pickedFrom, picksOne, usageText } from "../../supabase/functions/_shared/bot-product";

const list = [{ sku: "100", name: "Furadeira Bosch GSB 13", price: 300 }, { sku: "101", name: "Furadeira Simples 500W", price: 180 }];
const pick = (t: string) => { const p = picksOne(t, 2); return p ? pickedFrom(list, p)?.sku ?? null : null; };
const h = (t: string, bot = "") => helpAnswer(t, { bot: [bot], remind: true });
describe("escolha, uso e cadastro", () => {
  it("escolhe entre as opções", () => {
    for (const t of ["a primeira", "a bosch", "quero a mais cara", "a de 300", "opção 1", "a de R$ 270"]) expect(pick(t), t).toBe("100");
    for (const t of ["a segunda", "quero a simples", "qual a mais barata?", "a de 180 reais", "a 2ª opção".replace("2ª opção", "opção 2")]) expect(pick(t), t).toBe("101");
    for (const t of ["a furadeira", "a terceira", "a makita", "a vista", "na segunda", "segunda", "a de 500", "a segunda funciona em 220?", "a melhor", "bom dia", "a de 220"]) expect(pick(t), t).toBeNull();
    expect(picksOne("a primeira", 1)).toBeNull();
  });
  it("uso só quando o site afirma", () => {
    const p = { ...list[0], details: "Impacto para concreto e alvenaria\nNão indicada para metal\nMadeira: 25 mm" };
    expect(asksUse("serve pra furar concreto?")).toBe("concreto"); expect(asksUse("fura parede de tijolo?")).toBe("tijolo"); expect(asksUse("aguenta uso profissional?")).toBe("profissional");
    expect(asksUse("serve pra madeira?")).toBe("madeira"); expect(asksUse("tem serra pra cortar azulejo?")).toBeNull();
    expect(usageText(p, "concreto")).toContain("Sim!"); expect(usageText(p, "madeira")).toContain("25 mm"); expect(usageText(p, "metal")).toBeNull(); expect(usageText(p, "vidro")).toBeNull();
  });
  it("cadastro, boleto, endereço e avaliações", () => {
    for (const [t, k] of [["como faço o cadastro?", "register"], ["não tenho cadastro", "register"], ["gera o boleto", "boleto_how"], ["não sei comprar pelo site", "how_to_buy"], ["dá pra entregar em outro endereço?", "other_address"], ["mudei de endereço", "moved"], ["comprei errado", "wrong_buy"], ["feliz natal", "holiday"], ["vale a pena?", "reviews"], ["é bom esse produto?", "reviews"]]) expect(h(t)?.kind, t).toBe(k);
    for (const t of ["é boa pra madeira?", "quero cadastrar meu produto", "cadê o boleto do pedido", "não consigo comprar"]) expect(["register", "boleto_how", "reviews", "how_to_buy"], t).not.toContain(h(t)?.kind);
    expect(h("manda o pix", "🛒 Seu carrinho:\n• 2x Broca")?.reply).toContain("já está pronto"); expect(h("manda o pix")?.reply).toContain("Qual produto");
    expect(buysNow("vou querer")).toBe(1); expect(buysNow("vou querer pensar")).toBeNull();
  });
});
