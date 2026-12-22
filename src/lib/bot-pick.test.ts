import { describe, expect, it } from "vitest";
import { asksBusiness, asksMath, businessData, clientTexts, emailAsk, emailFix, mathText, parseOffer, pickedIndex, productLink, withLink } from "../../supabase/functions/_shared/bot-pick";

describe("escolhas do cliente", () => {
  it("posição", () => {
    const yes: [string, number][] = [["quero o segundo", 1], ["o primeiro", 0], ["gostei da terceira opção", 2], ["quero o 2", 1], ["opção 3", 2], ["o último", 2], ["primeiro", 0], ["e o segundo tem em 220v?", 1]];
    for (const [t, i] of yes) expect(pickedIndex(t, 3), t).toBe(i);
    for (const t of ["quero 2", "2", "segunda", "me chama na segunda", "o primeiro e o terceiro", "o quinto", "qual o último preço?", "quero o 5", "segunda-feira"]) expect(pickedIndex(t, 3), t).toBeNull();
    expect(pickedIndex("o primeiro", 1)).toBeNull();
  });
  it("link", () => {
    expect(productLink("tem esse? https://www.loja.com.br/furadeira-bosch-gsb-13.html?utm=1")).toMatchObject({ host: "loja.com.br", slug: "furadeira-bosch-gsb-13", words: "furadeira bosch gsb 13" });
    expect(productLink("https://www.amazon.com.br/Parafusadeira-Bosch-12V/dp/B08XYZ1234")?.words).toBe("parafusadeira bosch 12v");
    for (const t of ["https://www.instagram.com/p/abc-def/", "https://loja.com.br/checkout/cart", "https://wa.me/5547", "oi"]) expect(productLink(t), t).toBeNull();
    const l = productLink("tem esse? https://loja.com.br/furadeira-bosch")!;
    expect(withLink("tem esse? https://loja.com.br/furadeira-bosch", l, "100")).toBe("tem esse? (SKU 100)");
    expect(withLink("https://loja.com.br/furadeira-bosch", l, "")).toBe("Vocês têm furadeira bosch");
  });
  it("conta", () => {
    expect(asksMath("quanto fica 3 unidades?")).toEqual({ quantity: 3, times: null }); expect(asksMath("e em 5x?")).toEqual({ quantity: null, times: 5 });
    expect(asksMath("quanto fica 2 desses em 4 vezes no cartão?")).toEqual({ quantity: 2, times: 4 }); expect(asksMath("se eu levar 10")).toEqual({ quantity: 10, times: null });
    for (const t of ["quanto custa a furadeira?", "quero 2 unidades de disco", "quanto fica?", "3x", "quanto fica o frete para 3 unidades"]) expect(asksMath(t), t).toBeNull();
    const m = mathText("Trena (SKU T-1)", 100, 3, 12, true).replace(/\u00a0/g, " ");
    expect(m).toContain("*R$ 300,00*"); expect(m).toContain("até 10x"); expect(m).toContain("até 10x de *R$ 30,00*"); expect(m).toContain("*R$ 270,00*");
    expect(parseOffer(m)).toEqual([{ sku: "T-1", quantity: 3 }]);
  });
  it("e-mail", () => {
    const f = (t: string) => emailFix(t)?.fixed ?? null;
    expect(f("joao@gmial.com")).toBe("joao@gmail.com"); expect(f("joao@gmail.con")).toBe("joao@gmail.com"); expect(f("joao@gmail.com.br")).toBe("joao@gmail.com"); expect(f("ana@hotmal.com")).toBe("ana@hotmail.com"); expect(f("ana@gmail")).toBe("ana@gmail.com");
    for (const t of ["a@gmail.com", "a@yahoo.com.br", "a@mail.com", "a@empresa.com.br", "a@email.com", "a@gmaq.ind.br", "oi"]) expect(f(t), t).toBeNull();
    const ask = emailAsk({ typed: "joao@gmial.com", fixed: "joao@gmail.com" });
    const msgs = (r: string) => [{ direction: "in", content: "joao@gmial.com" }, { direction: "out", content: ask }, { direction: "in", content: r }];
    expect(clientTexts(msgs("sim"), (t) => t).at(-1)).toContain("joao@gmail.com"); expect(clientTexts(msgs("não, é outro"), (t) => t).at(-1)).toBe("não, é outro");
  });
  it("empresa", () => {
    for (const t of ["é para revenda", "vocês vendem no atacado?", "quero um orçamento no CNPJ", "somos uma construtora", "quero comprar para minha empresa"]) expect(asksBusiness(t), t).toBe(true);
    for (const t of ["qual o cnpj de vocês?", "emite nota no cnpj?", "tem furadeira?", "minha empresa já fez um pedido"]) expect(asksBusiness(t), t).toBe(false);
    expect(businessData("11.222.333/0001-81, 20 furadeiras")).toEqual({ cnpj: "11222333000181", wrong: false }); expect(businessData("11.222.333/0001-80")?.wrong).toBe(true);
    expect(businessData("20 furadeiras")).toEqual({ cnpj: null, wrong: false }); expect(businessData("vocês entregam?")).toBeNull();
  });
});
