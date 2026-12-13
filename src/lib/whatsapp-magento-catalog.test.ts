import { describe, expect, it } from "vitest";
import { extractCatalogSearchTerm, isCatalogQuestion } from "../../supabase/functions/_shared/whatsapp-magento-catalog";

describe("WhatsApp Magento catalog intent", () => {
  it("recognizes product and price questions", () => {
    expect(isCatalogQuestion("Vocês têm chave de impacto?")).toBe(true);
    expect(isCatalogQuestion("Qual o preço desse produto?")).toBe(true);
    expect(isCatalogQuestion("Tem estoque do SKU ABC-123?")).toBe(true);\n    expect(isCatalogQuestion("Adiciona 2 furadeiras ao carrinho")).toBe(true);
  });
  it("extracts the product phrase instead of sending the full question to Magento", () => {
    expect(extractCatalogSearchTerm("Vocês têm chave de impacto?")).toBe("chave de impacto");
    expect(extractCatalogSearchTerm("Qual o preço da furadeira?")).toBe("furadeira");
    expect(extractCatalogSearchTerm("Tem estoque do SKU ABC-123?")).toBe("SKU ABC-123");\n    expect(extractCatalogSearchTerm("Adiciona 2 furadeiras ao carrinho")).toBe("furadeiras ao carrinho");
  });
  it("does not classify ordinary greetings as catalog searches", () => {
    expect(isCatalogQuestion("Olá, tudo bem?")).toBe(false);
    expect(isCatalogQuestion("Obrigado pelo atendimento")).toBe(false);
  });
});
