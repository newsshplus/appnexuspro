import { wantsCheckout } from "../../supabase/functions/_shared/bot-close";
import { describe, expect, it } from "vitest";
import { asksHours, cartEdit, hoursText, plainAnswer, wantsNotice } from "../../supabase/functions/_shared/bot-cart";

const A = { sku: "100", name: "Furadeira Bosch GSB 13", quantity: 2, unit_price: 300 }, B = { sku: "102", name: "Broca 8mm", quantity: 1, unit_price: 25 };
const q = (t: string, items = [A, B], about = true) => { const r = cartEdit(t, items, about); return r ? `${r.sku}:${r.quantity}` : null; };

describe("carrinho direto, aviso e horário", () => {
  it("muda o item certo", () => {
    expect(q("tira a broca")).toBe("102:0"); expect(q("tira uma furadeira")).toBe("100:1"); expect(q("coloca mais uma broca")).toBe("102:2"); expect(q("muda a furadeira para 5")).toBe("100:5");
    expect(q("mais uma", [A])).toBe("100:3"); expect(q("deixa só 1", [A])).toBe("100:1"); expect(q("pode tirar a furadeira bosch")).toBe("100:0");
    for (const t of ["mais uma", "tira", "mais uma pergunta", "tira o parafuso", "não tira a broca", "tira o pedido", "muda a broca", "quero 3 brocas", "tira mais uma foto", "tira a broca?"]) expect(q(t), t).toBeNull();
    expect(q("mais uma", [A], false)).toBeNull();
  });
  it("e-mail junto com o pedido de fechar", () => { expect(wantsCheckout("a@gmail.com\npode montar", "", true)).toBe(true); expect(wantsCheckout("a@gmail.com", "", true)).toBe(false); });
  it("aviso de estoque", () => {
    for (const t of ["me avisa quando chegar", "pode me avisar sim", "quero ser avisado"]) expect(wantsNotice(t), t).toBe(true);
    for (const t of ["me avisa quando sair para entrega", "não precisa me avisar", "sim"]) expect(wantsNotice(t), t).toBe(false);
  });
  it("horário", () => {
    for (const t of ["qual o horário de atendimento?", "que horas vocês abrem?", "vocês estão abertos?", "abrem no sábado?", "até que horas atendem?", "qual o horário?"]) expect(asksHours(t), t).toBe(true);
    for (const t of ["qual o horário da entrega?", "tem furadeira?", "que horas chega meu pedido?", "horário para retirada"]) expect(asksHours(t), t).toBe(false);
    const day = { open: true, opens: 480, closes: 1080 }, h: any = { 1: day, 2: day, 3: day, 4: day, 5: day, 6: { open: true, opens: 480, closes: 750 }, 7: { open: false, opens: 0, closes: 0 } };
    expect(hoursText(h, null)).toContain("• segunda a sexta: das 8h às 18h\n• sábado: das 8h às 12h30"); expect(hoursText(h, "amanhã às 8h")).toContain("volta amanhã às 8h"); expect(hoursText({}, null)).toBe("");
  });
  it("sem IA", () => {
    expect(plainAnswer([{ sku: "1", name: "X", price: 100, inStock: true }])!.replace(/\u00a0/g, " ")).toContain("10x de *R$ 10,00*"); expect(plainAnswer([{ sku: "1", name: "X", price: 100, inStock: false }])).toBeNull();
  });
});
