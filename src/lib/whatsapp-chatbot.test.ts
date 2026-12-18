import { describe, expect, it } from "vitest";
import {
  canAutoReply,
  findHumanHandoffRequest,
  normalizeAdReferral,
  adReferralProduct,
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
  it("extrai o produto e o SKU de anúncio com descrição longa e ignora preço do anúncio", () => {
    const msg = "📢 Contato veio de um anúncio (Click to WhatsApp)\n• Título: HF Multiferramentas\n• Descrição: 🔧 Eleve o nível da sua oficina!\n\nO Elevador Hidráulico Reforçado 500kg p/ Motos – Strom LD-M04111 é a escolha ideal.\n\nPor: R$1.596,72\n\n#Oficina\n• Link do anúncio: https://fb.me/x\n• ID do anúncio: 1\n• Click ID (ctwa_clid): Afg";
    expect(adReferralProduct(msg)).toContain("LD-M04111");
    expect(adReferralProduct(msg)).toContain("Elevador Hidráulico");
    const out = normalizeAdReferral(msg);
    expect(out).not.toContain("1.596,72");
    expect(out).not.toContain("ctwa_clid");
  });
  it("acha o produto no texto corrido do anúncio quando não há código", () => {
    const msg = "Título: Converse conosco\n• Descrição: 🔧 FERRUGEM, SUJEIRA OU PEÇAS COM ACABAMENTO DESGASTADO?\n\nChega de perder tempo! 🚀\n\nCom a Cabine de Jateamento de Bancada 30L STROM, você ganha mais praticidade.\n\n✅ Disponível nas versões 110V e 220V\n• Link do anúncio: https://fb.me/x\n• ID do anúncio: 1\n• Click ID (ctwa_clid): Afg";
    const full = "📢 Contato veio de um anúncio (Click to WhatsApp)\n• " + msg;
    expect(adReferralProduct(full)).toBe("Cabine de Jateamento de Bancada 30L STROM");
  });
  it("reconhece o anúncio mesmo sem a linha de cabeçalho", () => {
    const msg = "Título: Converse conosco\n• Descrição: 🔧 FERRUGEM?\n\nCom a Cabine de Jateamento de Bancada 30L STROM, você ganha.\n\n• Link do anúncio: https://fb.me/x\n• ID do anúncio: 1\n• Click ID (ctwa_clid): Afg";
    expect(adReferralProduct(msg)).toBe("Cabine de Jateamento de Bancada 30L STROM");
    expect(normalizeAdReferral(msg)).not.toContain("ctwa_clid");
  });
});
