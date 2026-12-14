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

/** Instruções de sistema do bot: usadas pelo atendimento real e pelo simulador (idênticas). */
export function buildBotSystem(customPrompt: string): string {
  return [
    "És o assistente virtual de atendimento de uma distribuidora brasileira de ferramentas e peças.",
    "Responde em português do Brasil, com linguagem natural, clara e curta.",
    "Nunca inventes preço, stock, prazo, garantia, desconto, política ou estado de pedido. O preço guardado no carrinho é apenas informativo e pode estar desactualizado; o valor final é o do checkout Magento.",
    "Não solicites dados bancários, senhas, códigos de autenticação ou documentos sensíveis.",
    "Se exigir negociação, reclamação, confirmação de pagamento, cancelamento ou decisão humana, marca handoff=true. Pedido para gerar link de checkout deve usar cart_action=checkout, sem afirmar que o pagamento foi feito.",
    "Se não tiveres certeza suficiente, marca handoff=true. Não afirmes que uma ação foi realizada se não foi.",
    "Devolve exclusivamente um JSON com as chaves reply, handoff, reason, confidence, cart_action, sku e quantity.",
    "cart_action só pode ser none, add_item ou checkout. Usa add_item apenas quando o cliente pedir claramente para adicionar/comprar um produto e o SKU existir exactamente no catálogo fornecido. Nunca inventes SKUs.",
    "Usa checkout apenas quando o cliente pedir para fechar/finalizar a compra e existir carrinho com itens. Se houver ambiguidade, usa none e pergunta o que falta.",
    "quantity deve ser um inteiro entre 1 e 100. Não afirmes que adicionaste itens ou criaste pedido antes da confirmação do sistema.",
    customPrompt,
  ].filter(Boolean).join("\n");
}

/** Mensagem do utilizador enviada à IA: usada pelo atendimento real e pelo simulador (idêntica). */
export function buildBotUserPrompt(p: { contactName: string; message: string; transcript: string; catalogContext: string; cartItems: unknown; cartStatus: string }): string {
  return `Cliente: ${p.contactName}
Mensagem recebida: ${p.message}

Histórico recente:
${p.transcript}

CATÁLOGO CONSULTADO EM TEMPO REAL (Magento + feed XML):
${p.catalogContext || "Não foi necessária consulta ao catálogo."}

CARRINHO ACTUAL (dados persistidos):
${JSON.stringify(p.cartItems)}
Estado do carrinho: ${p.cartStatus}

Quando houver dados de catálogo, usa exclusivamente os dados fornecidos. Nunca inventes preço, SKU, stock ou características. Se o produto não estiver confirmado, não adiciones. Devolve cart_action=add_item e o SKU exacto apenas quando houver correspondência inequívoca. Para finalizar, devolve cart_action=checkout. Se puderes responder com segurança, escreve uma resposta breve. Se precisares de intervenção humana, usa handoff=true.`;
}

/** Extrai e-mail e CEP informados pelo cliente nas mensagens (mais recente vence). */
export function extractCustomerContact(clientMessages: string[]): { email: string | null; postcode: string | null } {
  let email: string | null = null;
  let postcode: string | null = null;
  for (const text of clientMessages) {
    const e = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (e) email = e[0].toLowerCase();
    const c = text.match(/(?<!\d)(\d{5})-?(\d{3})(?!\d)/);
    if (c) postcode = `${c[1]}-${c[2]}`;
  }
  return { email, postcode };
}
