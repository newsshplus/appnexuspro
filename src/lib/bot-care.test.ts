import { describe, expect, it } from "vitest";
import { asksPayLink, byBudget, inBudget, isUpset, plainDetails, priceWish, queueText, repeatsItself, saysPaid, wantsBot, wishNote } from "../../supabase/functions/_shared/bot-care";

describe("faixa de preço", () => {
  it("entende o valor e limpa a busca", () => {
    expect(priceWish("tem furadeira até 300 reais?")).toEqual({ wish: { min: null, max: 300, cheapest: false }, text: "tem furadeira?" });
    expect(priceWish("furadeira até R$ 1.500,00")?.wish.max).toBe(1500);
    expect(priceWish("compressor até 2 mil reais")?.wish.max).toBe(2000);
    expect(priceWish("lixadeira entre 200 e 500 reais")?.wish).toEqual({ min: 200, max: 500, cheapest: false });
    expect(priceWish("qual a furadeira mais barata?")).toMatchObject({ wish: { cheapest: true, max: null }, text: "qual a furadeira?" });
    expect(priceWish("tem mais barato?")?.wish.cheapest).toBe(true);
  });
  it("não confunde medida nem pedido de desconto", () => {
    for (const t of ["aguenta até 500 kg?", "prateleira de 20 a 30 cm", "faz mais barato?", "consegue deixar a furadeira mais barata?", "parcela até 10x", "quanto custa a furadeira"]) expect(priceWish(t), t).toBeNull();
  });
  it("ordena pelo tipo certo e avisa quando nada cabe", () => {
    const l = [{ name: "Broca para Furadeira", price: 9 }, { name: "Furadeira B", price: 400 }, { name: "Furadeira A", price: 320 }];
    const w = { min: null, max: 300, cheapest: false };
    expect(byBudget(l, "furadeiras", w).items.map((x) => x.name)).toEqual(["Furadeira A"]); // cabe no Pix
    expect(inBudget(340, w)).toBe(false);
    const none = byBudget(l, "furadeira", { ...w, max: 100 });
    expect(none.fits).toBe(false); expect(none.items[0].name).toBe("Furadeira A");
    expect(wishNote({ ...w, max: 100 }, none.items)).toContain("NENHUM");
  });
});
describe("cuidado com o cliente", () => {
  it("percebe irritação sem exagerar", () => {
    for (const t of ["Que absurdo, ninguém responde!", "isso é um descaso", "já falei 3 vezes", "você não entendeu", "péssimo atendimento"]) expect(isUpset(t), t).toBe(true);
    for (const t of ["preço absurdo de bom", "esse disco corta ferro ruim?", "já falei com meu marido", "saco de lixo tem?", "não respondi ontem, desculpa"]) expect(isUpset(t), t).toBe(false);
  });
  it("percebe repetição", () => {
    const r = "Qual a voltagem e a marca da furadeira que você procura para sua oficina?";
    expect(repeatsItself(r, ["Olá", r + " 😊"])).toBe(true); expect(repeatsItself(r, ["Qual a potência da lixadeira que você procura?"])).toBe(false); expect(repeatsItself("Tudo certo!", ["Tudo certo!"])).toBe(false);
  });
  it("entende pagamento", () => {
    for (const t of ["me manda o link do pedido de novo", "não consigo finalizar", "o link de pagamento expirou"]) expect(asksPayLink(t), t).toBe(true);
    for (const t of ["manda o link da furadeira", "o link não abre"]) expect(asksPayLink(t), t).toBe(false);
    expect(asksPayLink("o link não abre", "…entrar com o seu login por este link seguro")).toBe(true);
    for (const t of ["já paguei", "fiz o pix agora", "pagamento realizado"]) expect(saysPaid(t), t).toBe(true);
    for (const t of ["ainda não paguei", "como faço o pix", "já paguei caro nisso", "quando eu fizer o pix"]) expect(saysPaid(t), t).toBe(false);
  });
  it("fila e ficha", () => {
    expect(wantsBot("continuar com o robô")).toBe(true); expect(wantsBot("Robô")).toBe(true); expect(wantsBot("tem robô aspirador?")).toBe(false); expect(wantsBot("não quero robô")).toBe(false);
    expect(queueText("amanhã às 8h", false)).not.toContain("robô");
    expect(plainDetails("<style>.a{}</style><p>Pot&ecirc;ncia: 700&nbsp;W</p><ul><li>110V</li></ul>", "<p>110V</p>")).toBe("Potência: 700 W\n110V");
  });
});
