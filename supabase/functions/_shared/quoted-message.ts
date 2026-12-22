// Guarda na mensagem do cliente qual mensagem ele marcou ao responder, para todas as APIs.
import type { Quoted } from "./bot-sale.ts";
const flat = (t: unknown) => String(t ?? "").replace(/[*_~]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Nunca derruba o recebimento: sem a mensagem original, a resposta segue como mensagem comum. */
export async function linkQuoted(sb: any, conversationId: string, messageId: string, quoted: Quoted | null): Promise<void> {
  if (!quoted) return;
  try {
    let { data: hit } = await sb.from("whatsapp_messages").select("id").eq("conversation_id", conversationId).eq("external_message_id", quoted.id).limit(1).maybeSingle();
    // Algumas APIs não devolvem o identificador no envio: procura pelo texto.
    const want = flat(quoted.text).slice(0, 80);
    if (!hit && want.length >= 8) {
      const { data } = await sb.from("whatsapp_messages").select("id, content").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(60);
      hit = (data || []).find((m: any) => m.id !== messageId && flat(m.content).startsWith(want)) || null;
    }
    if (!hit) return;
    const { error } = await sb.from("whatsapp_messages").update({ context_id: String(hit.id), context_type: "reply" }).eq("id", messageId);
    if (error) console.error("[quoted-message]", error.message);
  } catch (e) { console.error("[quoted-message]", e); }
}

/** Texto da mensagem marcada por cada uma das mensagens recebidas. */
export async function loadQuoted(sb: any, conversationId: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const { data: rows } = await sb.from("whatsapp_messages").select("id, context_id, context_type").in("id", ids);
    const links = (rows || []).filter((r: any) => r.context_type === "reply" && r.context_id);
    if (!links.length) return out;
    const { data: found } = await sb.from("whatsapp_messages").select("id, content").eq("conversation_id", conversationId).in("id", links.map((r: any) => r.context_id));
    for (const l of links) { const t = String((found || []).find((f: any) => f.id === l.context_id)?.content || "").trim(); if (t) out.set(l.id, t); }
  } catch (e) { console.error("[quoted-message]", e); }
  return out;
}
