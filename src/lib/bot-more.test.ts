import { describe, expect, it } from "vitest";
import { helpAnswer, isGreeting } from "../../supabase/functions/_shared/bot-help";
import { asksBrand, asksDifference, brandText, differenceText } from "../../supabase/functions/_shared/bot-product";

const h = (t: string, said = "") => helpAnswer(t, { bot: [said], remind: true })?.kind;
describe("saudação, recusa, assuntos fora da venda, marca e comparação", () => {
  it("assuntos fora da venda", () => {
    for (const t of ["tem vaga de emprego?", "quero mandar currículo", "quero ser fornecedor", "trabalho com representação"]) expect(h(t), t).toBe("not_customer");
    for (const t of ["vocês consertam?", "assistência técnica", "tem assistência em Curitiba?", "serviço de manutenção"]) expect(h(t), t).toBe("repair");
    expect(h("posso pagar na entrega?")).toBe("pay_on_delivery");
    for (const t of ["tem furadeira?", "o frete é pago na entrega?", "vocês têm kit de manutenção?", "preciso trabalhar com madeira", "não"]) expect(h(t), t).toBeUndefined();
  });
  it("não insiste", () => {
    const offer = "Quer que eu coloque 1 no seu carrinho?";
    for (const t of ["não", "agora não", "não quero", "não precisa"]) expect(h(t, offer), t).toBe("declined");
    for (const t of ["não, quero duas", "quero", "não sei"]) expect(h(t, offer), t).toBeUndefined();
  });
  it("saudação", () => { for (const t of ["oi", "Olá, bom dia!", "boa tarde, tudo bem?"]) expect(isGreeting(t), t).toBe(true); expect(isGreeting("oi, tem broca?")).toBe(false); });
  it("marca", () => {
    expect(asksBrand("trabalha com makita?")).toBe("makita"); expect(asksBrand("vocês tem Black and Decker?")).toBe("black decker");
    for (const t of ["tem furadeira bosch?", "bosch", "tem martelo?", "tem disjuntor branco?"]) expect(asksBrand(t), t).toBeNull();
    expect(brandText("dewalt", [])).toContain("DeWalt em estoque");
  });
  it("comparação só com dados do site", () => {
    const p = (sku: string, details: string) => ({ sku, name: `Furadeira ${sku}`, price: 100, details });
    expect(differenceText([p("1", "Potência: 700 W\nPeso: 1,8 kg"), p("2", "Potência: 500 W\nPeso: 2 kg")])).toContain("• Potência: 500 W"); expect(differenceText([p("1", "Potência: 700 W"), p("2", "ótima")])).toBeNull();
    expect(asksDifference("qual a diferença entre as duas?")).toBe(true); expect(asksDifference("qual é melhor?")).toBe(false);
  });
});
