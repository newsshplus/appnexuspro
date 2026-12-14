import { describe, expect, it } from "vitest";
import { activeSpecialPrice, extractCatalogSearchTerm, isCatalogQuestion, searchTokens } from "../../supabase/functions/_shared/whatsapp-magento-catalog";
import { isLooseProductMessage, priceLines } from "../../supabase/functions/_shared/whatsapp-catalog-context";

describe("WhatsApp Magento catalog intent", () => {
  it("recognizes product and price questions", () => {
    expect(isCatalogQuestion("Vocês têm chave de impacto?")).toBe(true);
    expect(isCatalogQuestion("Qual o preço desse produto?")).toBe(true);
    expect(isCatalogQuestion("Tem estoque do SKU ABC-123?")).toBe(true);
    expect(isCatalogQuestion("Adiciona 2 furadeiras ao carrinho")).toBe(true);
  });
  it("extracts the product phrase instead of sending the full question to Magento", () => {
    expect(extractCatalogSearchTerm("Vocês têm chave de impacto?")).toBe("chave de impacto");
    expect(extractCatalogSearchTerm("Qual o preço da furadeira?")).toBe("furadeira");
    expect(extractCatalogSearchTerm("Tem estoque do SKU ABC-123?")).toBe("SKU ABC-123");
    expect(extractCatalogSearchTerm("Adiciona 2 furadeiras ao carrinho")).toBe("furadeiras");
  });
  it("does not classify ordinary greetings as catalog searches", () => {
    expect(isCatalogQuestion("Olá, tudo bem?")).toBe(false);
    expect(isCatalogQuestion("Obrigado pelo atendimento")).toBe(false);
  });
});

describe("preço promocional e condições de pagamento", () => {
  const row = (special: string, from = "", to = "") => ({
    custom_attributes: [
      { attribute_code: "special_price", value: special },
      { attribute_code: "special_from_date", value: from },
      { attribute_code: "special_to_date", value: to },
    ],
  });
  const now = Date.parse("2026-12-14T12:00:00-03:00");

  it("usa a promoção vigente dentro das datas", () => {
    expect(activeSpecialPrice(row("222.21", "2026-12-01 00:00:00", "2026-12-31 00:00:00"), 248.49, now)).toEqual({ price: 222.21, to: "2026-12-31" });
  });
  it("ignora promoção vencida, futura ou maior que o preço normal", () => {
    expect(activeSpecialPrice(row("222.21", "", "2026-12-10 00:00:00"), 248.49, now)).toBeNull();
    expect(activeSpecialPrice(row("222.21", "2026-12-20 00:00:00", ""), 248.49, now)).toBeNull();
    expect(activeSpecialPrice(row("300", "", ""), 248.49, now)).toBeNull();
    expect(activeSpecialPrice({ custom_attributes: [] }, 248.49, now)).toBeNull();
  });
  it("calcula a prazo, parcela de 10x e à vista com 10% de desconto", () => {
    const text = priceLines({ sku: "00433", name: "x", price: 222.21, regularPrice: 248.49, specialPrice: 222.21, specialTo: "2026-12-31", stockQty: 3, inStock: true });
    expect(text).toContain("222,21");
    expect(text).toContain("22,22");
    expect(text).toContain("199,99");
    expect(text).toContain("31/12/2026");
  });
});

describe("mensagens soltas com nome de produto", () => {
  it("consulta o catálogo mesmo sem verbo de compra", () => {
    for (const m of ["Moto elétrica", "Moto Elétrica Scooter", "estante de aço", "churrasqueria a bafo"]) {
      expect(isLooseProductMessage(m)).toBe(true);
    }
  });
  it("não consulta em saudações, agradecimentos e assuntos de pedido", () => {
    for (const m of ["oi", "Olá bom dia", "obrigado", "qual o status do meu pedido", "quero falar com atendente", "ok"]) {
      expect(isLooseProductMessage(m)).toBe(false);
    }
  });
});

describe("palavras de busca no Magento", () => {
  it("remove palavras de pergunta e pontuação", () => {
    expect(searchTokens(extractCatalogSearchTerm("Moto elétrica tem? Qual o valor ?"))).toEqual(["moto", "elétrica"]);
    expect(searchTokens(extractCatalogSearchTerm("qual o preço da furadeira?"))).toEqual(["furadeira"]);
    expect(searchTokens(extractCatalogSearchTerm("Churrasqueira De Inox Dobrável"))).toEqual(["churrasqueira", "inox", "dobrável"]);
  });
});
