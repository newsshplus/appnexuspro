import { describe, expect, it } from "vitest";
import { unslang } from "../../supabase/functions/_shared/chatbot-flow";
import { asksPrice } from "../../supabase/functions/_shared/bot-product";
import { asksDeadline, asksFreight } from "../../supabase/functions/_shared/bot-close";
import { helpAnswer } from "../../supabase/functions/_shared/bot-help";
import { cartCommand } from "../../supabase/functions/_shared/bot-sale";

const h = (t: string) => helpAnswer(t, { bot: [""], remind: true })?.kind;
describe("preço, prazo, ligação e como comprar", () => {
  it("abreviações", () => {
    expect(unslang("qto custa hj? ñ sei q dia")).toBe("quanto custa hoje? não sei que dia");
    for (const t of ["disco qnt-20", "modelo Q 10", "ana.q@x.com", "REF QTO/22"]) expect(unslang(t), t).toBe(t);
  });
  it("preço do produto em conversa", () => {
    for (const t of ["quanto custa?", "qual o valor?", "quanto é?", "preço", "quanto ta esse"]) expect(asksPrice(t), t).toEqual({ freight: false });
    expect(asksPrice("qual o valor e o frete?")).toEqual({ freight: true });
    for (const t of ["quanto custa a furadeira makita?", "qual o valor do frete?", "quanto custa o frete?", "quanto fica o frete?", "frete quanto?", "qual o valor total?", "quanto custa 3?", "qual o menor preço?"]) expect(asksPrice(t), t).toBeNull();
  });
  it("prazo", () => {
    for (const t of ["entrega hoje?", "preciso pra amanhã", "vocês entregam no sábado?", "qual transportadora?", "chega em quantos dias?"]) expect(asksDeadline(t), t).toBe(true);
    for (const t of ["quando chega?", "me liga amanhã", "meu pedido chega hoje?", "estão abertos hoje?", "preciso de broca", "quando chega no estoque?"]) expect(asksDeadline(t), t).toBe(false);
    expect(asksFreight("entrega hoje?")).toBe(true);
  });
  it("ligação, Pix, como comprar e parcelas", () => {
    for (const t of ["me liga", "pode me ligar?", "me liga amanhã de manhã"]) expect(h(t), t).toBe("call_me");
    for (const t of ["qual a chave pix?", "passa o pix", "manda a chave pix"]) expect(h(t), t).toBe("pix_key");
    for (const t of ["como faço pra comprar?", "como funciona a compra?"]) expect(h(t), t).toBe("how_to_buy");
    for (const t of ["quero parcelar em 12x", "tem juros?"]) expect(h(t), t).toBe("installments");
    for (const t of ["aceita pix?", "em 10x?", "quero 12 unidades", "disco 12x5", "como funciona o martelete?", "liga na tomada 220?"]) expect(h(t), t).toBeUndefined();
    expect(cartCommand("quero cancelar a compra do carrinho")).toBe("clear");
  });
});
