// Regras puras do chat do site: telefone digitado, pedido de contato e recados.
import type { AfterSale } from "./bot-sale.ts";
const DDD = /^(?:1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])$/;
/** Telefone com DDD. Sem o robô ter pedido, só vale se vier com "WhatsApp", "telefone" ou no formato (47) 99999-0000. */
export function phoneIn(text: string, asked: boolean): string {
  for (const m of String(text || "").matchAll(/(?<![\d@./-])(?:\+?55[\s.-]*)?\(?0?(\d{2})\)?[\s.-]*(9?[\s.]?\d{4})[\s.-]?(\d{4})(?![\d@]|[./-]\d)/g)) {
    const d = (m[1] + m[2] + m[3]).replace(/\D/g, "");
    if (!DDD.test(d.slice(0, 2)) || !(d.length === 11 ? d[2] === "9" : /[2-9]/.test(d[2])) || /(\d)\1{7}$/.test(d)) continue;
    if (asked || /\(\d{2}\)/.test(m[0]) || /\b(?:whats\w*|zap|telefone|celular|fone|contato|me (?:liga|ligue|chama|chame))\b/i.test(text)) return d;
  }
  return "";
}
export const showPhone = (d: string): string => `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;

export const CONTACT_ASK = "Para um vendedor falar com você, me passe seu *WhatsApp com DDD*";
export const NOTICE_ASK = "Para eu te avisar, me passe seu *WhatsApp com DDD*";
export const LEAD_MARK = "vai falar com você no WhatsApp";
export const asksContact = (said: string): boolean => /WhatsApp com DDD/.test(said);
export const leadText = (phone: string, returns: string | null): string => `Anotado! Nossa equipe ${LEAD_MARK} *${showPhone(phone)}*${returns ? `, assim que voltar ao atendimento (${returns})` : ""}. ✅\n\nSe o número estiver errado, é só me mandar o certo. Enquanto isso, posso ajudar com mais alguma coisa?`;
export const noticeText = (phone: string, name: string): string => `Combinado! Te aviso no WhatsApp *${showPhone(phone)}* assim que ${name} voltar ao estoque. 🔔\n\nQuer ver uma opção parecida enquanto isso?`;
/** Passagem para uma pessoa: sem contato, pede; com contato, confirma que a equipe foi avisada. */
export const withContact = (text: string, known: boolean): string => (known ? `${text}${text ? "\n\n" : ""}Já avisei nossa equipe, que ${LEAD_MARK}.` : asksContact(text) ? text : `${text}${text ? "\n\n" : ""}${CONTACT_ASK}.`);
export function serviceText(s: AfterSale): string {
  const need = s.kind === "problema" ? "o que aconteceu com o produto" : s.kind === "endereco" ? "o endereço novo completo, com CEP" : "o motivo";
  return `${s.kind === "problema" ? "Sinto muito por isso, vamos resolver." : "Entendi."} A nossa equipe cuida disso com você pelo WhatsApp.\n\nMe mande numa mensagem só:\n• o número do pedido\n• ${need}\n• seu *WhatsApp com DDD*`;
}
