import { describe, expect, it } from "vitest";
import { extractCatalogSearchTerm, isCatalogQuestion } from "../../supabase/functions/_shared/whatsapp-magento-catalog";

describe("WhatsApp Magento catalog intent", () => {
  it("recognizes product and price questions", () => {
    expect(isCatalogQuestion("Vocês têm chave de impacto?")).toBe(true);
    expect(isCatalogQuestion("Qual o preço desse produto?")).toBe(true);
    expect(isCatalogQuestion("Tem estoque do SKU ABC-123?")).toBe(true);
  });
  it("extracts the product phrase instead of sending the full question to Magento", () => {\n    expect(extractCatalogSearchTerm("Vocês têm chave de impacto?")).toBe("chave de impacto");\n    expect(extractCatalogSearchTerm("Qual o preço da furadeira?")).toBe("furadeira");\n    expect(extractCatalogSearchTerm("Tem estoque do SKU ABC-123?")).toBe("do SKU ABC-123");\n  });\n  it("does not classify ordinary greetings as catalog searches", () => {
    expect(isCatalogQuestion("Olá, tudo bem?")).toBe(false);
    expect(isCatalogQuestion("Obrigado pelo atendimento")).toBe(false);
  });
});
