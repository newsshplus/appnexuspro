import { describe, expect, it } from "vitest";
import { asksDeadline, asksFreight } from "../../supabase/functions/_shared/bot-close";
import { helpAnswer } from "../../supabase/functions/_shared/bot-help";
import { asksCode, asksIncluded, asksRestock, asksWhichVoltage, includedText, voltageText } from "../../supabase/functions/_shared/bot-product";
import { wantsSaved } from "../../supabase/functions/_shared/bot-cart";

const h = (t: string) => helpAnswer(t, { bot: [""], remind: true })?.kind;
describe("troca, voltagem, sem estoque, itens inclusos e carrinho guardado", () => {
  it("frete não responde troca nem exterior", () => {
    for (const t of ["qual o prazo de troca?", "qual o prazo de garantia?", "entregam em Portugal?", "vocês fazem entrega internacional?"]) { expect(asksDeadline(t), t).toBe(false); expect(asksFreight(t), t).toBe(false); }
    for (const t of ["qual o prazo?", "qual o prazo de entrega?", "qual o prazo para Joinville?"]) expect(asksDeadline(t), t).toBe(true);
  });
  it("troca, CEP e orçamento formal", () => {
    for (const t of ["aceitam troca?", "qual o prazo de troca?", "e se eu não gostar?", "posso devolver?"]) expect(h(t), t).toBe("return_policy");
    for (const t of ["meu cep é 89200-000", "89200000"]) expect(h(t), t).toBe("cep");
    for (const t of ["manda o orçamento por email", "quero orçamento em pdf"]) expect(h(t), t).toBe("formal_quote");
    for (const t of ["comprei e quero trocar", "como trocar a broca?", "posso trocar o disco?", "100012345", "quero um orçamento"]) expect(h(t), t).toBeUndefined();
  });
  it("tomada", () => {
    const p = { sku: "1", name: "Serra 220V", price: 10 };
    expect(asksWhichVoltage("posso ligar no 220?")).toBe(true);
    expect(voltageText(p, "funciona em 110?")).toMatch(/^Não: .*220V/); expect(voltageText(p, "posso ligar no 220?")).toMatch(/^Sim!/); expect(voltageText(p, "é 110 ou 220?")).toContain("é *220V*");
  });
  it("itens inclusos e código", () => {
    const p = { sku: "1", name: "X", price: 10, details: "Itens inclusos:\n1 furadeira\n1 maleta plástica\nBateria vendida separadamente" };
    expect(asksIncluded("vem com maleta?")).toBe("maleta"); expect(asksIncluded("acompanha baterias?")).toBe("bateria"); expect(asksIncluded("tem maleta?")).toBeNull();
    expect(includedText(p, "maleta")).toContain("Sim, acompanha"); expect(includedText(p, "bateria")).toBeNull();
    expect(asksCode("qual o código?")).toBe(true); expect(asksCode("qual o código do cupom?")).toBe(false); expect(asksCode("código de rastreio")).toBe(false);
  });
  it("reposição e guardar", () => {
    for (const t of ["quando volta?", "tem previsão?", "pode encomendar?", "quando chega?"]) expect(asksRestock(t), t).toBe("date"); expect(asksRestock("tem parecido?")).toBe("similar"); expect(asksRestock("quanto custa?")).toBeNull();
    for (const t of ["guarda pra mim", "salva o carrinho", "deixa separado pra mim"]) expect(wantsSaved(t), t).toBe(true); for (const t of ["deixa pra lá", "guarda-corpo", "deixa eu ver"]) expect(wantsSaved(t), t).toBe(false);
  });
});
