export interface CartLike {
  total_value: number | null;
  updated_at: string | null;
  is_returning: boolean | null;
  phone: string | null;
  customer_email: string | null;
  checkout_step: string | null;
  coupon_code?: string | null;
}

export interface CartScore { score: number; label: "quente" | "morno" | "frio"; reasons: string[] }

/**
 * Nota de 0 a 100 para priorizar quem chamar primeiro.
 * Valor (até 35) + janela de tempo (até 30) + cliente recorrente (15) + contato possível (10) + avanço no checkout (10).
 * Já contatado recentemente derruba a nota para não insistir.
 */
export function scoreCart(c: CartLike, now = new Date(), contactedHoursAgo: number | null = null): CartScore {
  const reasons: string[] = [];
  let score = 0;

  const value = Number(c.total_value) || 0;
  const valuePts = Math.min(35, (Math.log10(Math.max(value, 1)) / Math.log10(20000)) * 35); // ~R$20 mil = máximo
  score += valuePts;
  if (value >= 1500) reasons.push(`valor alto (R$ ${Math.round(value).toLocaleString("pt-BR")})`);

  const hours = c.updated_at ? Math.max(0, (now.getTime() - new Date(c.updated_at).getTime()) / 3600000) : 999;
  // Janela de ouro: 1–24h. Antes de 1h o cliente ainda pode estar comprando; depois de 72h esfria.
  let timePts = 0;
  if (hours < 1) timePts = 8;
  else if (hours <= 24) timePts = 30;
  else if (hours <= 72) timePts = 30 - ((hours - 24) / 48) * 20;
  else if (hours <= 24 * 14) timePts = 10 - ((hours - 72) / (24 * 11)) * 10;
  score += timePts;
  if (hours >= 1 && hours <= 24) reasons.push("na janela de ouro (1–24h)");
  else if (hours < 1) reasons.push("acabou de abandonar");

  if (c.is_returning) { score += 15; reasons.push("cliente recorrente"); }
  if (c.phone && c.phone.replace(/\D/g, "").length >= 10) { score += 10; reasons.push("tem WhatsApp"); }
  else if (c.customer_email) score += 3;
  if (c.checkout_step && /payment|shipping|review|pagamento|entrega/i.test(c.checkout_step)) { score += 10; reasons.push("avançou no checkout"); }
  if (c.coupon_code) { score += 3; reasons.push("usou cupom"); }

  if (contactedHoursAgo != null && contactedHoursAgo < 48) { score *= 0.35; reasons.push("já contatado há pouco"); }

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, label: score >= 65 ? "quente" : score >= 40 ? "morno" : "frio", reasons };
}
