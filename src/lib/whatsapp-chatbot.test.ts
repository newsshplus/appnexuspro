import { describe, expect, it } from "vitest";
import {
  canAutoReply,
  findHumanHandoffRequest,
  parseChatbotDecision,
} from "../../supabase/functions/_shared/whatsapp-chatbot";

describe("WhatsApp autonomous chatbot safety", () => {
  it("recognizes explicit requests for a human", () => {
    expect(findHumanHandoffRequest("Quero falar com um atendente")).toBe("atendente");
    expect(findHumanHandoffRequest("Preciso de reembolso")).toBe("reembolso");
    expect(findHumanHandoffRequest("Olá, tudo bem?")).toBeNull();
  });

  it("parses a valid structured decision and clamps confidence", () => {
    expect(parseChatbotDecision('{"reply":"Olá!","handoff":false,"confidence":1.4}')).toEqual({
      reply: "Olá!",
      handoff: false,
      reason: "",
      confidence: 1,
      sector: "",
      showCards: false,
      cartAction: "none",
      sku: "",
      quantity: 1,
    });
  });

  it("rejects malformed or non-numeric decisions", () => {
    expect(parseChatbotDecision("não é JSON")).toBeNull();
    expect(parseChatbotDecision('{"reply":"Olá","confidence":"alta"}')).toBeNull();
  });

  it("only allows automatic replies with sufficient confidence", () => {
    expect(canAutoReply({ reply: "Posso ajudar.", handoff: false, reason: "", confidence: 0.9, cartAction: "none", sku: "", quantity: 1 })).toBe(true);
    expect(canAutoReply({ reply: "Resposta incerta.", handoff: false, reason: "", confidence: 0.4, cartAction: "none", sku: "", quantity: 1 })).toBe(false);
    expect(canAutoReply({ reply: "Não devo responder.", handoff: true, reason: "sensível", confidence: 1, cartAction: "none", sku: "", quantity: 1 })).toBe(false);
    expect(canAutoReply(null)).toBe(false);
  });
});
