// Encontra por onde falar com um cliente da loja (pelo telefone do pedido) e registra a mensagem enviada na conversa.
import { wantsOut } from "./bot-talk.ts";
import { routeFor, type SendTarget } from "./channel-bridge.ts";
import { getInboxSecrets } from "./inbox-secrets.ts";
import { phoneKey } from "./order-status.ts";
import { digitsOnly, normalizeBrPhone } from "./phone.ts";
import { sendWhatsAppMessage } from "./whatsapp-provider.ts";

/** Conversas do cliente: a da caixa escolhida primeiro, depois a mais recente. Compara DDD + 8 dígitos. */
export async function conversationsOf(sb: any, phone: string, inbox: { id: string; organization_id: string }): Promise<any[]> {
  const key = phoneKey(phone);
  if (!key) return [];
  const { data } = await sb.from("whatsapp_conversations").select("id, inbox_id, contact_phone, contact_name, last_message_at")
    .eq("organization_id", inbox.organization_id).ilike("contact_phone", `%${key.slice(-8)}`).order("last_message_at", { ascending: false }).limit(20);
  const mine = (data || []).filter((c: any) => phoneKey(c.contact_phone) === key);
  return [...mine.filter((c: any) => c.inbox_id === inbox.id), ...mine.filter((c: any) => c.inbox_id !== inbox.id)];
}

const OPT_OUT = /^\s*(sair|parar|stop|remover|descadastrar|n[aã]o quero( mais)?)\s*[.!]?\s*$/i;
/** Pediu para sair: na lista de descadastro ou na última mensagem que mandou. `since`: só conta o pedido feito depois dessa data. */
export async function optedOut(sb: any, phone: string, conversationIds: string[] = [], since = ""): Promise<boolean> {
  const key = phoneKey(phone);
  for (const id of conversationIds) {
    const { data: last } = await sb.from("whatsapp_messages").select("content").eq("conversation_id", id).eq("direction", "in").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (OPT_OUT.test(String(last?.content || "")) || wantsOut(String(last?.content || ""))) { await sb.from("whatsapp_optouts").upsert({ phone: digitsOnly(normalizeBrPhone(phone)) }); return true; }
  }
  const { data } = await sb.from("whatsapp_optouts").select("phone, created_at").ilike("phone", `%${key.slice(-8)}`).limit(20);
  return (data || []).some((r: any) => phoneKey(r.phone) === key && (!since || !(Date.parse(r.created_at) <= Date.parse(since))));
}

export async function addOptout(sb: any, phone: string): Promise<void> {
  const { error } = await sb.from("whatsapp_optouts").upsert({ phone: digitsOnly(normalizeBrPhone(phone)) });
  if (error) throw new Error("Não foi possível registrar o descadastro: " + error.message);
}
export async function removeOptout(sb: any, phone: string): Promise<void> {
  const key = phoneKey(phone);
  const { data } = await sb.from("whatsapp_optouts").select("phone").ilike("phone", `%${key.slice(-8)}`).limit(20);
  const mine = (data || []).filter((r: any) => phoneKey(r.phone) === key).map((r: any) => r.phone);
  if (mine.length) await sb.from("whatsapp_optouts").delete().in("phone", mine);
}

/** Destino de envio. `cold`: permite abrir conversa nova pelo número direto (nunca pela API oficial, que exige modelo aprovado). */
export async function findTarget(sb: any, inbox: any, phone: string, name: string, cfg: any, cold: boolean): Promise<SendTarget | null> {
  for (const conv of (await conversationsOf(sb, phone, inbox)).slice(0, 3)) {
    const own = conv.inbox_id === inbox.id ? inbox : (await sb.from("whatsapp_inboxes").select("*").eq("id", conv.inbox_id).maybeSingle()).data;
    if (!own || (own.status && own.status !== "connected" && own.provider !== "meta_cloud_api")) continue;
    const t = await routeFor(sb, own, { id: conv.id, contact_phone: conv.contact_phone, contact_name: conv.contact_name || name }, cfg);
    if (t) return t;
  }
  if (!cold) return null;
  let direct = inbox;
  if (inbox.provider === "meta_cloud_api") {
    if (!cfg.bridge_enabled || !cfg.bridge_direct_inbox_id) return null;
    direct = (await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.bridge_direct_inbox_id).maybeSingle()).data;
  }
  if (!direct || direct.provider === "meta_cloud_api" || (direct.status && direct.status !== "connected")) return null;
  const to = normalizeBrPhone(phone);
  const { data: conv } = await sb.from("whatsapp_conversations").upsert({ organization_id: direct.organization_id, inbox_id: direct.id, contact_phone: to, ...(name ? { contact_name: name } : {}), status: "open" }, { onConflict: "inbox_id,contact_phone" }).select("id").single();
  return conv ? { inbox: direct, secrets: await getInboxSecrets(sb, direct), conversationId: conv.id, phone: digitsOnly(to) } : null;
}

export async function deliverText(sb: any, target: SendTarget, content: string): Promise<boolean> {
  const { inbox, conversationId } = target;
  const r = await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets: target.secrets, phone: target.phone, content });
  if (!r.ok) { console.error("[customer-target] envio recusado", inbox.provider, r.status); return false; }
  const d: any = await r.json().catch(() => ({}));
  await sb.from("whatsapp_messages").insert({ conversation_id: conversationId, inbox_id: inbox.id, organization_id: inbox.organization_id, direction: "out", content, status: "sent", sent_by: null, external_message_id: String(d?.messages?.[0]?.id || d?.key?.id || d?.data?.key?.id || "") || null });
  await sb.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString(), last_message_preview: content.slice(0, 120) }).eq("id", conversationId);
  return true;
}
