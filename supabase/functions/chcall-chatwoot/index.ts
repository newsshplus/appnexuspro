// Endpoint compatível com a API pública Chatwoot usada pelo CHCall.
// As credenciais são verificadas por caixa; nunca devolve Access Token.
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { recordWhatsAppMetric } from "../_shared/whatsapp-telemetry.ts";

const headers = { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, "Access-Control-Allow-Headers": "authorization, api_access_token, content-type", "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");
const obj = (value: unknown): Record<string, any> => value && typeof value === "object" ? value as Record<string, any> : {};
const phoneFrom = (body: Record<string, any>) => {
  const contact = obj(body.contact), sender = obj(body.sender);
  for (const value of [body.identifier, body.source_id, contact.identifier, sender.identifier, body.phone_number, body.phone, contact.phone_number, contact.phone, sender.phone_number, sender.phone]) {
    const raw = String(value ?? "").trim();
    if (/@(lid|g\.us|broadcast|newsletter)$/i.test(raw)) continue;
    if (/[a-z]/i.test(raw) && !/@(s\.whatsapp\.net|c\.us)$/i.test(raw)) continue;
    const number = digits(raw.replace(/@(s\.whatsapp\.net|c\.us)$/i, ""));
    if (number.length >= 8 && number.length <= 15) return number;
  }
  return "";
};
const firstAttachment = (body: Record<string, any>) => {
  const data = obj(body.data);
  const attachments = Array.isArray(body.attachments) ? body.attachments : Array.isArray(data.attachments) ? data.attachments : [];
  return obj(attachments[0] ?? body.attachment ?? data.attachment);
};
const attachmentFields = (body: Record<string, any>) => {
  const attachment = firstAttachment(body);
  const rawUrl = attachment.data_url ?? attachment.url ?? attachment.file_url ?? attachment.data ?? null;
  const url = typeof rawUrl === "string" && rawUrl.trim() ? rawUrl.trim() : null;
  const rawType = String(attachment.file_type ?? attachment.type ?? attachment.media_type ?? "").toLowerCase();
  const mediaType = ["image", "video", "audio", "document", "sticker"].includes(rawType) ? rawType : null;
  const mediaMime = String(attachment.content_type ?? attachment.mime_type ?? attachment.mimetype ?? "") || null;
  const mediaName = String(attachment.file_name ?? attachment.filename ?? attachment.name ?? "") || null;
  return { mediaUrl: url, mediaType, mediaMime, mediaName };
};
const messageText = (body: Record<string, any>) => {
  const text = body.content ?? body.message ?? body.text ?? obj(body.data).content;
  if (typeof text === "string" && text.trim()) return text.trim();
  const type = attachmentFields(body).mediaType;
  return type ? `[${type === "image" ? "Imagem" : type === "video" ? "Vídeo" : type === "audio" ? "Áudio" : "Ficheiro"} recebido pelo CHCall]` : "";
};
async function runChatbot(inboxId: string, conversationId: string, messageId: string) {
  const base = Deno.env.get("SUPABASE_URL") || "", key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!base || !key) return;
  const task = fetch(`${base}/functions/v1/whatsapp-chatbot`, { method: "POST", headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ inbox_id: inboxId, conversation_id: conversationId, inbound_message_id: messageId }), signal: AbortSignal.timeout(25000) }).then(async r => { if (!r.ok) console.error("[chcall-chatwoot] chatbot:", r.status, await r.text()); }).catch(e => console.error("[chcall-chatwoot] chatbot:", e));
  const runtime = (globalThis as any).EdgeRuntime;
  if (typeof runtime?.waitUntil === "function") runtime.waitUntil(task); else await task;
}
serve(withAuth("public", async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*\/chcall-chatwoot/, "").replace(/^\/api\/chatwoot(?=\/|$)/, "").replace(/\/$/, "") || "/";
    const publicMatch = path.match(/^\/public\/api\/v1\/inboxes\/([^/]+)(\/.*)?$/);
    const accountMatch = path.match(/^\/api\/v1\/accounts\/([^/]+)(\/.*)?$/);
    if (!publicMatch && !accountMatch) return json({ error: "Rota Chatwoot não suportada." }, 404);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let inbox: any = null, secrets: any = null, rest = "";
    if (publicMatch) {
      const identifier = decodeURIComponent(publicMatch[1]);
      const { data: rows } = await sb.from("whatsapp_inbox_secrets").select("inbox_id").eq("chcall_inbox_identifier", identifier).eq("chcall_enabled", true).limit(1);
      const inboxId = rows?.[0]?.inbox_id;
      if (!inboxId) return json({ error: "inbox not found" }, 404);
      const { data } = await sb.from("whatsapp_inboxes").select("*").eq("id", inboxId).eq("provider", "chcall_api").maybeSingle();
      inbox = data; rest = publicMatch[2] || "";
    } else {
      const token = req.headers.get("api_access_token") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return json({ error: "unauthorized" }, 401);
      const { data: rows } = await sb.from("whatsapp_inbox_secrets").select("inbox_id").eq("chcall_access_token", token).eq("chcall_account_id", decodeURIComponent(accountMatch[1])).eq("chcall_enabled", true).limit(1);
      const inboxId = rows?.[0]?.inbox_id;
      if (!inboxId) return json({ error: "unauthorized" }, 401);
      const { data } = await sb.from("whatsapp_inboxes").select("*").eq("id", inboxId).eq("provider", "chcall_api").maybeSingle();
      inbox = data; rest = accountMatch[2] || "";
    }
    if (!inbox) return json({ error: "inbox not found" }, 404);
    secrets = await getInboxSecrets(sb, inbox);
    if (!secrets.chcallEnabled) return json({ error: "integration disabled" }, 403);

    const body = req.method === "GET" ? {} : obj(await req.json().catch(() => ({})));
    if (req.method === "POST" && /^\/contacts\/?$/.test(rest)) {
      const phone = phoneFrom(body);
      if (!phone) return json({ error: "phone_number required" }, 422);
      const name = String(body.name ?? obj(body.contact).name ?? phone);
      return publicMatch
        ? json({ id: phone, source_id: phone, pubsub_token: phone, name, phone_number: phone, avatar_url: null })
        : json({ payload: { contact: { id: phone, name, phone_number: phone, identifier: phone, avatar_url: null, contact_inboxes: [{ source_id: phone, inbox: { id: secrets.chcallInboxId } }] } } });
    }
    const contactMatch = rest.match(/^\/contacts\/([^/]+)\/conversations\/?$/);
    if (contactMatch && req.method === "POST") {
      const phone = digits(decodeURIComponent(contactMatch[1])) || phoneFrom(body);
      if (!phone) return json({ error: "phone_number required" }, 422);
      return json({ id: Number(phone), contact_id: phone, inbox_id: Number(secrets.chcallInboxId) });
    }
    const messageMatch = rest.match(/^\/contacts\/([^/]+)\/conversations\/([^/]+)\/messages\/?$/)
      || rest.match(/^\/conversations\/([^/]+)\/messages\/?$/);
    if (messageMatch && req.method === "POST") {
      // O CHCall usa o ID da conversa como número do contacto. Na rota pública, o telefone está no segundo grupo; na rota de aplicação, no primeiro.
      const conversationPhone = messageMatch[2] ? digits(decodeURIComponent(messageMatch[2])) : digits(decodeURIComponent(messageMatch[1]));
      const phone = phoneFrom(body) || (conversationPhone.length >= 8 && conversationPhone.length <= 15 ? conversationPhone : "");
      if (!phone) return json({ error: "conversation not resolved" }, 422);
      const content = messageText(body);
      const attachment = attachmentFields(body);
      if (!content && !attachment.mediaUrl) return json({ error: "message content required" }, 422);
      const externalId = String(body.echo_id ?? body.source_id ?? body.id ?? body.message_id ?? `chcall_${crypto.randomUUID()}`);
      const timestamp = Number(body.created_at ?? body.timestamp);
      const createdAt = new Date(Number.isFinite(timestamp) && timestamp > 0 ? (timestamp < 1e12 ? timestamp * 1000 : timestamp) : Date.now()).toISOString();
      const { data: conversation, error: convError } = await sb.from("whatsapp_conversations").upsert({
        organization_id: inbox.organization_id, inbox_id: inbox.id, contact_phone: phone,
        ...(body.name || obj(body.contact).name ? { contact_name: String(body.name || obj(body.contact).name) } : {}),
        status: "open",
      }, { onConflict: "inbox_id,contact_phone" }).select().single();
      if (convError || !conversation) throw convError || new Error("conversation create failed");
      const outgoing = String(body.message_type ?? "").toLowerCase() === "outgoing" || String(body.message_type) === "1";
      const { data: saved, error: saveError } = await sb.from("whatsapp_messages").upsert({
        conversation_id: conversation.id, inbox_id: inbox.id, organization_id: inbox.organization_id,
        direction: outgoing ? "out" : "in", content,
        media_url: attachment.mediaUrl, media_type: attachment.mediaType,
        media_mime: attachment.mediaMime, media_name: attachment.mediaName,
        external_message_id: externalId,
        status: outgoing ? "sent" : "received", created_at: createdAt,
      }, { onConflict: "external_message_id", ignoreDuplicates: true }).select("id").maybeSingle();
      if (saveError) throw saveError;
      if (saved?.id && !outgoing) {
        await recordWhatsAppMetric(sb, { organizationId: inbox.organization_id, inboxId: inbox.id, conversationId: conversation.id, messageId: saved.id, eventType: "inbound_received", eventKey: "inbound_received:" + saved.id, provider: "chcall_api", occurredAt: createdAt });
        await runChatbot(inbox.id, conversation.id, saved.id);
      }
      return json({ id: saved?.id ?? externalId, conversation_id: Number(phone), content });
    }
    if (req.method === "GET" && /^\/contacts\/[^/]+\/conversations\/?$/.test(rest)) {
      const phone = digits(decodeURIComponent(rest.match(/^\/contacts\/([^/]+)/)![1]));
      return json({ payload: [{ id: Number(phone), inbox_id: Number(secrets.chcallInboxId), status: "open", contact_id: phone }] });
    }
    if (req.method === "GET" && /^\/contacts\/search\/?$/.test(rest)) {
      const phone = digits(url.searchParams.get("q"));
      return json({ payload: phone ? [{ id: phone, name: phone, phone_number: phone, identifier: phone }] : [] });
    }
    return json(publicMatch ? {} : { payload: [], data: [] });
  } catch (error) {
    console.error("[chcall-chatwoot] erro:", error);
    return json({ error: error instanceof Error ? error.message : "internal error" }, 500);
  }
}));
