import { describe, expect, it } from "vitest";
import { isCatalogQuestion } from "../../supabase/functions/_shared/whatsapp-magento-catalog";

describe("WhatsApp Magento catalog intent", () => {
  it("recognizes product and price questions", () => {
    expect(isCatalogQuestion("Vocês têm chave de impacto?")).toBe(true);
    expect(isCatalogQuestion("Qual o preço desse produto?")).toBe(true);
    expect(isCatalogQuestion("Tem estoque do SKU ABC-123?")).toBe(true);
  });
  it("does not classify ordinary greetings as catalog searches", () => {
    expect(isCatalogQuestion("Olá, tudo bem?")).toBe(false);
    expect(isCatalogQuestion("Obrigado pelo atendimento")).toBe(false);
  });
});
