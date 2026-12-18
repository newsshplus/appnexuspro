import { describe, expect, it } from "vitest";
import {
  canAutoReply,
  findHumanHandoffRequest,
  normalizeAdReferral,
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

describe("Mensagens de anúncio Click to WhatsApp", () => {
  it("converte o bloco técnico numa frase com o produto e remove IDs", () => {
    const out = normalizeAdReferral("📢 Contato veio de um anúncio (Click to WhatsApp)\n• Título: Converse conosco\n• Descrição: Expansor manual de pneus - ZT-108 - STROM\n• Link do anúncio: https://fb.me/x\n• Click ID (ctwa_clid): Afhq");
    expect(out).toContain("Expansor manual de pneus - ZT-108 - STROM");
    expect(out).not.toContain("ctwa_clid");
    expect(out).not.toContain("fb.me");
  });
  it("não altera mensagens normais", () => {
    expect(normalizeAdReferral("Quero um compressor")).toBe("Quero um compressor");
  });
});
