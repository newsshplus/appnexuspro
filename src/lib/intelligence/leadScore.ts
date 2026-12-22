/** Nota 0–100 de conversas de WhatsApp: quem tem mais chance de fechar agora (mesma ideia do scoreCart, para conversas). */
export interface LeadInput {
  lastInboundAt: string | null; lastOutboundAt: string | null; inboundCount: number; intentHits: number;
  openQuoteValue: number; humanReplied: boolean;
}
export interface LeadScore { score: number; label: "quente" | "morno" | "frio"; reasons: string[] }
export const INTENT_RE = /pre[çc]o|valor|quanto|or[çc]amento|cota[çc][ãa]o|comprar|fechar|fechamos|pix|boleto|frete|prazo|dispon[ií]vel|estoque|quero|me manda|link/i;

export function scoreLead(i: LeadInput, now = new Date()): LeadScore {
  const reasons: string[] = [];
  let score = 0;
  const hrs = i.lastInboundAt ? (now.getTime() - new Date(i.lastInboundAt).getTime()) / 3600_000 : Infinity;
  if (hrs <= 1) { score += 30; reasons.push("falou na última hora"); }
  else if (hrs <= 6) { score += 22; reasons.push("falou hoje"); }
  else if (hrs <= 24) { score += 12; reasons.push("falou nas últimas 24 h"); }
  else if (hrs <= 72) score += 5;
  score += Math.min(15, i.inboundCount * 2);
  if (i.intentHits > 0) { score += Math.min(25, i.intentHits * 8); reasons.push("pediu preço, prazo ou fechamento"); }
  if (i.openQuoteValue > 0) { score += 20; reasons.push("tem proposta em aberto"); }
  const waiting = i.lastInboundAt && (!i.lastOutboundAt || new Date(i.lastOutboundAt) < new Date(i.lastInboundAt));
  if (waiting) { score += 10; reasons.push(i.humanReplied ? "aguardando resposta" : "ainda sem resposta de vendedor"); }
  else if (i.lastOutboundAt && (now.getTime() - new Date(i.lastOutboundAt).getTime()) / 3600_000 > 48) { score -= 15; reasons.push("não respondeu há mais de 2 dias"); }
  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, label: score >= 65 ? "quente" : score >= 35 ? "morno" : "frio", reasons };
}
