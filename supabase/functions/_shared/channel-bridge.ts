// Ponte de canal: quando o lead veio pela API oficial (Meta), as etapas automáticas (pós-venda, cobrança, lista de espera,
// follow-up fora da janela de 24h, chamada perdida e avisos ao gestor) seguem pelo número direto (Evolution),
// avisando UMA vez que o atendimento continua por este número da empresa.
import { digitsOnly } from "./phone.ts";
import { getInboxSecrets } from "./inbox-secrets.ts";
import { sendWhatsAppMessage } from "./whatsapp-provider.ts";

export type BridgeConfig = { direct_inbox_id: string; official_number: string; direct_number: string };
export type SendTarget = { inbox: any; secrets: any; conversationId: string | null; phone: string };

export async function loadConfig(sb: any): Promise<any> {
  const { data } = await sb.from("system_settings").select("value").eq("key", "daily_digest_config").maybeSingle();
  try { return JSON.parse(data?.value || "{}"); } catch (_) { return {}; }
}

/** Para um contato de caixa Meta, devolve o destino de envio pelo número direto (introduzindo-se uma vez). null = ponte não configurada/indisponível. */
export async function bridgeFor(sb: any, metaInbox: any, contactPhone: string, contactName: string | null, cfg?: any): Promise<SendTarget | null> {
  try {
    cfg = cfg ?? await loadConfig(sb);
    if (!cfg.bridge_enabled || !cfg.bridge_direct_inbox_id || cfg.bridge_direct_inbox_id === metaInbox.id) return null;
    const { data: direct } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.bridge_direct_inbox_id).maybeSingle();
    if (!direct || direct.provider === "meta_cloud_api" || (direct.status && direct.status !== "connected")) return null;
    const phone = digitsOnly(contactPhone), tail = phone.slice(-8);
    if (tail.length < 8) return null;
    const secrets = await getInboxSecrets(sb, direct);

    const { data: conv } = await sb.from("whatsapp_conversations").upsert({
      organization_id: direct.organization_id, inbox_id: direct.id, contact_phone: phone,
      ...(contactName ? { contact_name: contactName } : {}), status: "open",
    }, { onConflict: "inbox_id,contact_phone" }).select("id").single();
    if (!conv) return null;

    const { data: known } = await sb.from("whatsapp_channel_bridges").select("id").eq("phone_tail", tail).maybeSingle();
    if (!known) {
      const first = String(contactName || "").trim().split(/\s+/)[0];
      const official = cfg.bridge_official_number ? ` (${cfg.bridge_official_number})` : "";
      const text = `Olá${first ? " " + first : ""}! Você entrou em contato com a gente pelo nosso número oficial${official}. Estamos dando continuidade ao seu atendimento por este número, que é o contato direto da empresa. 😊`;
      const resp = await sendWhatsAppMessage({ provider: direct.provider || "evolution_api", inbox: direct, secrets, phone, content: text });
      if (!resp.ok) return null;
      await sb.from("whatsapp_messages").insert({ conversation_id: conv.id, inbox_id: direct.id, organization_id: direct.organization_id, direction: "out", content: text, status: "sent", sent_by: null });
      await sb.from("whatsapp_channel_bridges").insert({ phone_tail: tail, official_inbox_id: metaInbox.id, direct_inbox_id: direct.id, direct_conversation_id: conv.id, contact_name: contactName });
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500));
    }
    return { inbox: direct, secrets, conversationId: conv.id, phone };
  } catch (e) { console.error("[channel-bridge]", e); return null; }
}

/** Envia texto ao gestor: se a caixa configurada é a oficial (Meta) e há ponte, usa o número direto (sem a regra das 24 h). */
export async function sendToManagers(sb: any, cfg: any, text: string): Promise<number> {
  if (!cfg.inbox_id || !(cfg.phones || []).length) return 0;
  let { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.inbox_id).maybeSingle();
  if (inbox?.provider === "meta_cloud_api" && cfg.bridge_enabled && cfg.bridge_direct_inbox_id) {
    const { data: direct } = await sb.from("whatsapp_inboxes").select("*").eq("id", cfg.bridge_direct_inbox_id).maybeSingle();
    if (direct && direct.provider !== "meta_cloud_api") inbox = direct;
  }
  if (!inbox) return 0;
  const secrets = await getInboxSecrets(sb, inbox);
  let n = 0;
  for (const phone of cfg.phones) { const r = await sendWhatsAppMessage({ provider: inbox.provider || "evolution_api", inbox, secrets, phone, content: text }); if (r.ok) n++; }
  return n;
}
