import { phoneKey } from "./messages";

/** Indicação sem cadastro: o link leva um código com o começo do id da conversa de quem indicou, e a própria mensagem recebida é o registro. */
export const referralCode = (conversationId: string) => `IND-${conversationId.replace(/-/g, "").slice(0, 8).toLowerCase()}`;
export const parseReferral = (text: string | null | undefined) => String(text || "").match(/\bIND-([0-9a-f]{8})\b/i)?.[1].toLowerCase() ?? null;
/** Parceiro usa o id do contato no CRM, porque pode nunca ter conversado no WhatsApp. */
export const partnerCode = (contactId: string) => `PAR-${contactId.replace(/-/g, "").slice(0, 8).toLowerCase()}`;
export const parsePartner = (text: string | null | undefined) => String(text || "").match(/\bPAR-([0-9a-f]{8})\b/i)?.[1].toLowerCase() ?? null;
/** Faixa de ids que começam com o código (uuid não aceita busca por texto). */
export const codeRange = (code: string): [string, string] => [`${code}-0000-0000-0000-000000000000`, `${code}-ffff-ffff-ffff-ffffffffffff`];
const codeLink = (inboxPhone: string, code: string) => {
  const d = inboxPhone.replace(/\D/g, "");
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}?text=${encodeURIComponent(`Olá! Vim por indicação (${code}) e gostaria de atendimento.`)}`;
};
export const referralLink = (inboxPhone: string, conversationId: string) => codeLink(inboxPhone, referralCode(conversationId));
export const partnerLink = (inboxPhone: string, contactId: string) => codeLink(inboxPhone, partnerCode(contactId));
export const inviteMessage = (name: string | null, link: string) => {
  const f = String(name || "").trim().split(/\s+/)[0];
  return `Olá${f ? `, ${f}` : ""}! Obrigado pela confiança na nossa empresa. 🙏\n\nSe você conhece alguém que também precisa dos nossos produtos, é só encaminhar este link que a pessoa já cai direto no nosso atendimento:\n${link}`;
};

export interface RefMsg { conversation_id: string; content: string | null; created_at: string }
export interface RefConv { id: string; contact_name: string | null; contact_phone: string | null }
export interface RefOrder { whatsapp_conversation_id: string | null; customer_phone: string | null; status: string; total_value: number | null; created_at: string }
export interface Referral { from: RefConv; to: RefConv; at: string; proposals: number; paid: number }

/** Cada indicado conta uma vez, para o primeiro que indicou. Quem abre o próprio link não conta. */
export function buildReferrals(msgs: RefMsg[], convs: RefConv[], orders: RefOrder[], partners: RefConv[] = []): Referral[] {
  const byId = new Map(convs.map((c) => [c.id, c]));
  const byCode = new Map([...convs.map((c): [string, RefConv] => [referralCode(c.id), c]), ...partners.map((c): [string, RefConv] => [partnerCode(c.id), c])]);
  const seen = new Set<string>(), out: Referral[] = [];
  for (const m of [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const ind = parseReferral(m.content), par = parsePartner(m.content), to = byId.get(m.conversation_id), from = byCode.get(ind ? `IND-${ind}` : `PAR-${par}`);
    if (!to || !from) continue;
    const k = phoneKey(to.contact_phone) || to.id;
    if (from.id === to.id || k === phoneKey(from.contact_phone) || seen.has(k)) continue;
    seen.add(k);
    const os = orders.filter((o) => o.created_at >= m.created_at && (o.whatsapp_conversation_id === to.id || (k.length === 8 && phoneKey(o.customer_phone) === k)));
    out.push({ from, to, at: m.created_at, proposals: os.length, paid: os.filter((o) => o.status === "paid").reduce((a, o) => a + Number(o.total_value || 0), 0) });
  }
  return out.reverse();
}
