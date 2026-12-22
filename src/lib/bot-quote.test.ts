import { describe, expect, it } from "vitest";
import { acceptsQuote, asksReorder, parseQuote, parseShoppingList, pickForTerm, quoteText, QUOTE_LIST } from "../../supabase/functions/_shared/bot-quote";
import { matchFaq, scrub, teamReturns, type Hours } from "../../supabase/functions/_shared/bot-knowledge";

const p = (sku: string, name: string, stockQty = 10) => ({ sku, name, price: 10, regularPrice: 10, specialPrice: null, specialTo: null, stockQty, inStock: stockQty > 0 });
describe("lista de materiais", () => {
  it("lê os formatos comuns", () => {
    expect(parseShoppingList("Bom dia, segue a lista:\n2 furadeiras bosch\n5x disco de corte 7 pol\n- broca 8mm - 3 un\nluva nitrílica\nobrigado")).toEqual([
      { quantity: 2, term: "furadeiras bosch" }, { quantity: 5, term: "disco de corte 7 pol" }, { quantity: 3, term: "broca 8mm" }, { quantity: 1, term: "luva nitrílica" }]);
    expect(parseShoppingList("preciso de 2 furadeiras, 10 discos de corte e 3 trenas")).toEqual([{ quantity: 2, term: "furadeiras" }, { quantity: 10, term: "discos de corte" }, { quantity: 3, term: "trenas" }]);
    expect(parseShoppingList("1) 4 cadeados\n2) 2 correntes")).toEqual([{ quantity: 4, term: "cadeados" }, { quantity: 2, term: "correntes" }]);
  });
  it("não confunde conversa comum com lista", () => {
    for (const t of ["quero 2 furadeiras", "tem furadeira 220V e 110V?", "tem carrinho de 500 kg e 800 kg?", "suporta 2 toneladas e 3 metros?", "Rua Nilo, 149, 89200-000 Joinville", "meu e-mail é a@b.com", "2 anos de garantia e 3 meses de troca", "oi\ntudo bem\ntem furadeira?", "parcela em 2 vezes, 3 vezes?"]) expect(parseShoppingList(t), t).toEqual([]);
  });
  it("só escolhe produto que bate", () => {
    const list = [p("1", "Broca Aço Rápido 10mm"), p("2", "Broca Aço Rápido 8 mm", 0), p("3", "Broca Concreto 8mm")];
    expect(pickForTerm(list, "broca 8mm", 2)).toMatchObject({ product: { sku: "3" }, others: true });
    expect(pickForTerm(list, "broca 6mm", 1)).toBeNull(); expect(pickForTerm(list, "serra circular", 1)).toBeNull();
    expect(pickForTerm([p("4", "Broca 18mm")], "broca 8mm", 1)).toBeNull();
  });
  it("lê de volta o próprio orçamento", () => {
    const t = quoteText(QUOTE_LIST, [{ quantity: 2, sku: "LD-M01102", name: "Carrinho (7 gavetas)", price: 100 }, { quantity: 1, sku: "9", name: "Trena", price: 10.55 }], ["luva"], [], false);
    expect(parseQuote(t)).toEqual([{ quantity: 2, sku: "LD-M01102" }, { quantity: 1, sku: "9" }]);
    expect(t).toMatch(/210,55.*189,50/); expect(parseQuote("• 2x X (SKU 1): R$ 1")).toEqual([]);
  });
  it("entende sim e recompra", () => {
    for (const t of ["Sim!", "pode colocar", "isso mesmo", "ok, pode sim"]) expect(acceptsQuote(t), t).toBe(true);
    for (const t of ["sim, mas tira o disco", "quero só a furadeira", "não", "pode ser 3?", "quanto fica o frete"]) expect(acceptsQuote(t), t).toBe(false);
    for (const t of ["quero repetir meu último pedido", "manda o mesmo da última vez", "quero de novo o que comprei"]) expect(asksReorder(t), t).toBe(true);
    for (const t of ["o mesmo defeito de sempre", "cadê meu último pedido", "é o mesmo produto?", "quero o mesmo modelo"]) expect(asksReorder(t), t).toBe(false);
  });
});
describe("respostas da loja e horário", () => {
  const faq = [{ id: "1", q: "Vocês dão garantia nos produtos?", a: "Sim, 3 meses." }, { id: "2", q: "Posso retirar na loja?", a: "Sim, em Joinville." }];
  it("acha a resposta certa", () => {
    expect(matchFaq(faq, "tem garantia?")).toMatchObject({ sure: true, items: [{ id: "1" }] });
    expect(matchFaq(faq, "consigo retirar aí?").items[0].id).toBe("2");
    expect(matchFaq(faq, "tem furadeira bosch com garantia de fábrica para concreto?").sure).toBe(false);
    expect(matchFaq(faq, "tem furadeira?")).toEqual({ items: [], sure: false });
  });
  it("diz quando a equipe volta", () => {
    const h: Hours = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { open: d <= 5, opens: 480, closes: 1095 }]));
    const at = (s: string) => teamReturns(h, Date.parse(s + "-03:00"));
    expect(at("2026-12-22T10:00")).toBeNull(); expect(at("2026-12-22T07:00")).toBe("hoje às 8h"); expect(at("2026-12-22T19:00")).toBe("amanhã às 8h"); expect(at("2026-12-25T19:00")).toBe("segunda-feira às 8h");
    expect(teamReturns(null)).toBeNull(); expect(teamReturns({})).toBeNull();
  });
  it("tira contatos", () => expect(scrub("fale com a@b.com ou 47 99999-0000 hoje")).toBe("fale com ou hoje"));
});
