import { describe, expect, it } from "vitest";
import { parseChatbotDecision } from "../../supabase/functions/_shared/whatsapp-chatbot";

describe("WhatsApp shopping decision parsing", () => {
  it("accepts a validated add-item instruction", () => {
    const decision = parseChatbotDecision(JSON.stringify({
      reply: "Adicionei o produto.",
      handoff: false,
      reason: "",
      confidence: 0.95,
      cart_action: "add_item",
      sku: "ABC-123",
      quantity: 2,
    }));
    expect(decision?.cartAction).toBe("add_item");
    expect(decision?.sku).toBe("ABC-123");
    expect(decision?.quantity).toBe(2);
  });

  it("accepts checkout intent without fabricating a payment confirmation", () => {
    const decision = parseChatbotDecision(JSON.stringify({
      reply: "Vou gerar o link.",
      handoff: false,
      reason: "",
      confidence: 0.95,
      cart_action: "checkout",
    }));
    expect(decision?.cartAction).toBe("checkout");
  });

  it("rejects invalid cart actions and quantities", () => {
    const decision = parseChatbotDecision(JSON.stringify({
      reply: "Resposta.",
      handoff: false,
      confidence: 0.9,
      cart_action: "delete_everything",
      sku: "ABC-123",
      quantity: 9999,
    }));
    expect(decision?.cartAction).toBe("none");
    expect(decision?.quantity).toBe(1);
  });
});
