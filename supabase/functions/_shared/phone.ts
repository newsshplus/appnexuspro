/**
 * Normaliza telefone digitado pelo usuário para dígitos com DDI do Brasil (ex.: 5511999998888).
 * Só acrescenta o 55 quando o número veio sem DDI (10/11 dígitos). Não altera o 9º dígito:
 * o WhatsApp de algumas contas antigas usa o JID sem o 9 e mudar isso criaria conversas duplicadas.
 */
export function normalizeBrPhone(raw: unknown): string {
  const d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!d) return "";
  if ((d.length === 10 || d.length === 11) && !d.startsWith("55")) return `55${d}`;
  return d;
}

/** Dígitos puros (usado para JIDs recebidos, que já trazem o DDI correto de qualquer país). */
export const digitsOnly = (raw: unknown): string => String(raw ?? "").replace(/\D/g, "");
