import { describe, expect, it } from "vitest";
import { addsItem, cartEdit, swapsItem } from "../../supabase/functions/_shared/bot-cart";
import { saysDone, saysPaid } from "../../supabase/functions/_shared/bot-care";
import { helpAnswer } from "../../supabase/functions/_shared/bot-help";
import { asksBusiness } from "../../supabase/functions/_shared/bot-pick";
import { asksAboutOrder } from "../../supabase/functions/_shared/order-status";

const cart = [{ sku: "100", name: "Furadeira Bosch", quantity: 2, unit_price: 300 }] as any;
describe("mudanças no carrinho e depois do link", () => {
  it("quantidade", () => {
    for (const t of ["quero só uma", "fecha com 1 só", "só uma", "na verdade só 1"]) expect(cartEdit(t, cart, true), t).toEqual({ sku: "100", quantity: 1 });
    expect(cartEdit("coloca mais uma", cart, true)).toEqual({ sku: "100", quantity: 3 });
    for (const t of ["só isso", "quero só saber o preço", "só um momento", "quero só uma broca"]) expect(cartEdit(t, cart, true), t).toBeNull();
  });
  it("acrescentar outro produto", () => {
    expect(addsItem("acrescenta 2 brocas")).toEqual({ quantity: 2, term: "brocas" }); expect(addsItem("Coloca também uma serra mármore no carrinho")).toEqual({ quantity: 1, term: "serra mármore" });
    for (const t of ["coloca mais uma", "coloca 2 no carrinho", "adiciona 2 unidades", "coloca 2 dessas", "tem como colocar 2 brocas?", "coloca um desconto"]) expect(addsItem(t), t).toBeNull();
  });
  it("trocar", () => {
    expect(swapsItem("troca pela simples", cart)).toEqual({ sku: "100", term: "furadeira simples" }); expect(swapsItem("quero trocar a furadeira pela serra marmore", cart)).toEqual({ sku: "100", term: "serra marmore" });
    for (const t of ["troca pela de 220v", "quero trocar meu pedido por outro", "troca por outra", "muda o endereço pelo novo"]) expect(swapsItem(t, cart), t).toBeNull();
    expect(swapsItem("troca pela simples", [])).toBeNull();
  });
  it("nome que aparece em dois itens", () => {
    const two = [...cart, { sku: "102", name: "Broca para Furadeira 8mm", quantity: 1, unit_price: 25 }] as any;
    expect(cartEdit("tira a furadeira", two, true)).toEqual({ sku: "100", quantity: 0 }); expect(cartEdit("tira a broca", two, true)?.sku).toBe("102"); expect(swapsItem("troca a furadeira pela simples", two)?.sku).toBe("100");
  });
  it("depois do link, empresa e nota", () => {
    for (const t of ["já fiz o pedido", "finalizei a compra", "Pronto, fiz o pedido!"]) expect(saysDone(t), t).toBe(true);
    for (const t of ["quero fazer o pedido", "não fiz o pedido", "fiz o pedido errado"]) expect(saysDone(t), t).toBe(false); expect(saysPaid("já fiz o pedido")).toBe(false);
    expect(asksBusiness("é pra empresa")).toBe(true); expect(asksAboutOrder("qual o número do meu pedido?")).toBe(true);
    expect(helpAnswer("quero nota no cnpj", { bot: [""], remind: true })?.kind).toBe("invoice_data"); expect(helpAnswer("a nota do pedido veio com cnpj errado", { bot: [""], remind: true })).toBeNull();
  });
});
