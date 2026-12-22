import { describe, expect, it } from "vitest";
import { asksDeadline } from "../../supabase/functions/_shared/bot-close";
import { helpAnswer, missingFact } from "../../supabase/functions/_shared/bot-help";
import { asksDiscount } from "../../supabase/functions/_shared/bot-sale";
import { wantsOut } from "../../supabase/functions/_shared/bot-talk";
import { asksAboutOrder } from "../../supabase/functions/_shared/order-status";

const h = (t: string) => helpAnswer(t, { bot: [""], remind: true })?.kind;
describe("frases comuns de cliente", () => {
  it("parar de receber", () => {
    for (const t of ["quero parar de receber mensagens", "não me mandem mais mensagem", "me tira dessa lista", "não quero mais receber ofertas", "quero sair da lista"]) expect(wantsOut(t), t).toBe(true);
    for (const t of ["tira a broca da lista", "não quero receber em casa", "quero receber mensagens", "não quero mais", "parei de receber o boleto", "cancelar pedido"]) expect(wantsOut(t), t).toBe(false);
  });
  it("pedido atrasado", () => {
    for (const t of ["ainda não chegou", "meu pedido atrasou", "não recebi minha encomenda", "minha compra não chegou", "a entrega está atrasada"]) expect(asksAboutOrder(t), t).toBe(true);
    for (const t of ["não recebi o boleto", "ainda não recebi o link", "a entrega é demorada?", "não recebi resposta", "se atrasar a entrega?"]) expect(asksAboutOrder(t), t).toBe(false);
  });
  it("quantidade e promoção", () => {
    for (const t of ["tem desconto pra 10 unidades?", "preço por quantidade", "se levar 20 tem desconto?", "desconto em grande quantidade"]) expect(h(t), t).toBe("volume_price");
    for (const t of ["tem desconto?", "faz por 250?", "tem desconto pra 2 unidades?", "tem desconto de 10%?"]) expect(h(t), t).toBeUndefined();
    for (const t of ["tem promoção?", "está em promoção?", "tem desconto pra 2 unidades?", "tem desconto se levar 3?"]) expect(asksDiscount(t), t).toEqual({ offer: null });
    expect(asksDiscount("o que está em promoção?")).toBeNull();
  });
  it("pagamento, catálogo e presença", () => {
    expect(h("quero trocar a forma de pagamento")).toBe("change_payment"); expect(h("quanto fica no débito?")).toBe("other_payment"); expect(h("aceita vale alimentação?")).toBe("other_payment");
    expect(h("manda o catálogo")).toBe("catalog"); expect(h("tem alguém aí?")).toBe("here");
    for (const t of ["amanhã eu compro", "quando receber eu compro", "compro semana que vem"]) expect(h(t), t).toBe("thinking");
    expect(h("quero comprar amanhã cedo")).toBeUndefined();
  });
  it("datas e loja", () => {
    for (const t of ["chega antes do natal?", "entregam até dia 24?", "chega até o natal?", "chega amanhã?"]) expect(asksDeadline(t), t).toBe(true); expect(asksDeadline("tem furadeira pra o dia a dia?")).toBe(false);
    for (const t of ["vocês são de onde?", "tem retirada?", "de onde vocês são?"]) expect(missingFact(t, ""), t).toBeTruthy(); expect(missingFact("tem mala de rodinha?", "")).toBeNull();
  });
});
