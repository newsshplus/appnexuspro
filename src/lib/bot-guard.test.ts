import { describe, expect, it } from "vitest";
import { guardFacts } from "../../supabase/functions/_shared/bot-close";
import { missedIt } from "../../supabase/functions/_shared/bot-care";
import { buysNow } from "../../supabase/functions/_shared/bot-product";
import { asksAboutOrder } from "../../supabase/functions/_shared/order-status";

const P = { sku: "100", name: "Furadeira X", inStock: true, details: "Potência 700 W. Garantia: 6 meses." };
const g = (t: string, known: string[] = []) => guardFacts(t, { products: [P], known });
describe("dados que só a loja pode confirmar", () => {
  it("garantia, telefone, endereço e horário", () => {
    const r = g("A Furadeira X é ótima para concreto. Tem garantia de 12 meses. Quer levar?");
    expect(r.fixed).toEqual(["garantia"]); expect(r.reply).toBe("A Furadeira X é ótima para concreto.\n\nPara confirmar a garantia, escreva *atendente* que eu chamo nossa equipe.\n\nQuer levar?");
    expect(g("Ela tem garantia de 6 meses.").fixed).toEqual([]); expect(g("A garantia é de 1 ano.", ["Garantia de 12 meses"]).fixed).toEqual([]);
    expect(g("Nosso telefone é (47) 3333-4444.").fixed).toEqual(["telefone"]); expect(g("Nosso telefone é (47) 3333-4444.", ["Fone 47 33334444"]).fixed).toEqual([]);
    expect(g("Ficamos na Rua das Flores, 123, centro.").fixed).toEqual(["endereço"]); expect(g("Ficamos na Rua das Flores, 123.", ["Rua das Flores, 123"]).fixed).toEqual([]);
    expect(g("Estamos na Rua Blumenau, 10.").fixed).toEqual(["endereço"]);
    expect(g("Atendemos das 8h às 18h.").fixed).toEqual(["horário"]); expect(g("Atendemos das 8h às 18h.", ["das 8h às 18h"]).fixed).toEqual([]);
    for (const t of ["A furadeira tem 700 W e pesa 2 kg.", "Fica em até 10x de R$ 30,00.", "A bateria funciona por 2 horas.", "Você quer com garantia de 12 meses?"]) expect(g(t).fixed, t).toEqual([]);
  });
  it("não entendeu", () => {
    for (const t of ["não foi isso que perguntei", "vc não respondeu minha pergunta", "não é isso", "nada a ver"]) expect(missedIt(t), t).toBe(true);
    for (const t of ["não é isso, quero a de 220v", "não", "não era esse modelo"]) expect(missedIt(t), t).toBe(false);
  });
  it("compra direta", () => {
    for (const [t, n] of [["quero 2", 2], ["vou levar", 1], ["quero esse", 1], ["vou querer 3 unidades", 3], ["coloca no carrinho", 1], ["pode separar duas pra mim", 2]] as const) expect(buysNow(t), t).toBe(n);
    for (const t of ["quero", "quero o 2", "quero ver", "não quero esse", "quero outra", "quero furadeira", "quero 220v", "quero os dois", "quero esse?", "coloca mais uma"]) expect(buysNow(t), t).toBeNull();
  });
  it("número do pedido", () => {
    expect(asksAboutOrder("pedido 100012345")).toBe(true); expect(asksAboutOrder("o número do pedido é 100012345")).toBe(true);
    for (const t of ["cancelar pedido 100012345", "nota do pedido 100012345", "quero fazer um pedido"]) expect(asksAboutOrder(t), t).toBe(false);
  });
});
