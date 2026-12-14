export type ChatbotDecision = {
  reply: string;
  handoff: boolean;
  reason: string;
  confidence: number;
  cartAction: "none" | "add_item" | "checkout";
  sku: string;
  quantity: number;
};

const HUMAN_HANDOFF_TERMS = [
  "atendente", "humano", "pessoa", "falar com alguém", "falar com alguem",
  "reclamação", "reclamacao", "reclamar", "cancelar", "cancelamento",
  "estorno", "reembolso", "chargeback", "procon", "advogado", "processo",
];

export function findHumanHandoffRequest(text: string): string | null {
  const normalized = String(text || "").toLowerCase();
  return HUMAN_HANDOFF_TERMS.find((term) => normalized.includes(term)) || null;
}

export function parseChatbotDecision(raw: string): ChatbotDecision | null {
  const clean = String(raw || "").replace(/```json|```/g, "").trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(clean.slice(start, end + 1));
    const confidence = Number(value.confidence ?? value.confianca ?? 0);
    if (!Number.isFinite(confidence)) return null;
    return {
      reply: String(value.reply || value.resposta || "").trim().slice(0, 1200),
      handoff: value.handoff === true || value.transferir === true,
      reason: String(value.reason || value.motivo || "").trim().slice(0, 240),
      confidence: Math.max(0, Math.min(1, confidence)),
      cartAction: ["add_item", "checkout"].includes(String(value.cart_action || "").toLowerCase()) ? String(value.cart_action).toLowerCase() as "add_item" | "checkout" : "none",
      sku: String(value.sku || "").trim().slice(0, 100),
      quantity: Number.isInteger(Number(value.quantity ?? 1)) && Number(value.quantity ?? 1) >= 1 && Number(value.quantity ?? 1) <= 100 ? Number(value.quantity ?? 1) : 0,
    };
  } catch {
    return null;
  }
}

export function canAutoReply(decision: ChatbotDecision | null): decision is ChatbotDecision {
  return Boolean(decision && !decision.handoff && decision.confidence >= 0.72 && decision.reply);
}
