// Endpoint compatível com a API pública Chatwoot usada pelo CHCall.
// As credenciais são verificadas por caixa; nunca devolve Access Token.
import { quotedFrom } from "../_shared/bot-sale.ts";
import { linkQuoted } from "../_shared/quoted-message.ts";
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
const CHCALL_MEDIA_BUCKET = "whatsapp-inbound";
const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
const allowedMediaMime = (mime: string) => /^(image\/(jpeg|png|webp|gif)|video\/(mp4|quicktime|webm)|audio\/(mpeg|mp4|ogg|opus|wav|webm)|application\/(pdf|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet)|text\/plain)$/i.test(mime);
async function persistAttachment(sb: any, inbox: any, secrets: any, body: Record<string, any>) {
  const attachment = firstAttachment(body);
  const raw = attachment.data_url ?? attachment.url ?? attachment.file_url ?? attachment.data ?? null;
  if (!raw || typeof raw !== "string") return { ...attachmentFields(body), storagePath: null };
  let bytes: Uint8Array | null = null;
  let mime = String(attachment.content_type ?? attachment.mime_type ?? attachment.mimetype ?? "").split(";")[0].trim();
  if (raw.startsWith("data:")) {
    const comma = raw.indexOf(",");
    if (comma < 6) throw new Error("Anexo CHCall com data URL inválida");
    const metadata = raw.slice(5, comma);
    mime = metadata.split(";")[0].trim() || mime || "application/octet-stream";
    const payload = raw.slice(comma + 1);
    try { bytes = /;base64/i.test(metadata) ? Uint8Array.from(atob(payload), ch => ch.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(payload)); }
    catch { throw new Error("Não foi possível descodificar o anexo CHCall"); }
  } else if (raw.startsWith("https://")) {
    const expectedHost = (() => { try { return new URL(secrets.chcallWebhookUrl).host; } catch { return ""; } })();
    const mediaUrl = new URL(raw);
    if (!expectedHost || mediaUrl.host !== expectedHost || mediaUrl.protocol !== "https:") throw new Error("URL de anexo recusada: o host não corresponde ao servidor CHCall configurado");
    const response = await fetch(mediaUrl, { signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!response.ok) throw new Error("CHCall não disponibilizou o anexo (HTTP " + response.status + ")");
    if (Number(response.headers.get("content-length") || 0) > MAX_MEDIA_BYTES) throw new Error("Anexo excede o limite de 20 MB");
    mime = (response.headers.get("content-type") || mime || "application/octet-stream").split(";")[0].trim();
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Resposta do anexo CHCall sem conteúdo legível");
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_MEDIA_BYTES) {
          await reader.cancel();
          throw new Error("Anexo excede o limite de 20 MB");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else throw new Error("Formato de anexo CHCall não suportado");
  if (!bytes?.byteLength || bytes.byteLength > MAX_MEDIA_BYTES) throw new Error("Anexo vazio ou superior a 20 MB");
  if (!allowedMediaMime(mime)) throw new Error("Tipo de ficheiro não permitido: " + (mime || "desconhecido"));
  const type = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "document";
  const ext = (String(attachment.file_name ?? attachment.filename ?? attachment.name ?? "").match(/\.([a-z0-9]{1,8})$/i)?.[1] || mime.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin").toLowerCase();
  const safeName = crypto.randomUUID() + "." + ext;
  const path = inbox.organization_id + "/" + inbox.id + "/" + safeName;
  const { error } = await sb.storage.from(CHCALL_MEDIA_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (error) throw new Error("Falha ao guardar anexo no Storage: " + error.message);
  return { ...attachmentFields(body), mediaUrl: "storage://" + CHCALL_MEDIA_BUCKET + "/" + path, mediaType: type, mediaMime: mime, mediaName: String(attachment.file_name ?? attachment.filename ?? attachment.name ?? safeName), storagePath: path };
}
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
  const task = fetch(`${base}/functions/v1/whatsapp-chatbot`, { method: "POST", headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ inbox_id: inboxId, conversation_id: conversationId, inbound_message_id: messageId }), signal: AbortSignal.timeout(58000) }).then(async r => { if (!r.ok) console.error("[chcall-chatwoot] chatbot:", r.status, await r.text()); }).catch(e => console.error("[chcall-chatwoot] chatbot:", e));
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
      if (!accountMatch) return json({ error: "Rota Chatwoot não suportada." }, 404);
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

    let body: Record<string, any> = {};
    if (req.method !== "GET") {
      const contentType = req.headers.get("content-type") || "";
      if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
        const form = await req.formData();
        const fields: Record<string, any> = {}, attachments: Record<string, any>[] = [];
        for (const [key, value] of form.entries()) {
          if (value instanceof File) {
            if (value.size > MAX_MEDIA_BYTES) return json({ error: "Anexo excede o limite de 20 MB" }, 413);
            const bytes = new Uint8Array(await value.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            attachments.push({ data_url: "data:" + (value.type || "application/octet-stream") + ";base64," + btoa(binary), file_type: value.type.split("/")[0], content_type: value.type, file_name: value.name });
          } else fields[key] = String(value);
        }
        body = { ...fields, attachments };
      } else body = obj(await req.json().catch(() => ({})));
    }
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
      let attachment = attachmentFields(body);
      if (attachment.mediaUrl) attachment = await persistAttachment(sb, inbox, secrets, body);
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
        await linkQuoted(sb, conversation.id, saved.id, quotedFrom(body));
        await runChatbot(inbox.id, conversation.id, saved.id);
      }
      return json({ id: saved?.id ?? externalId, conversation_id: Number(phone), content });
    }
    if (req.method === "GET" && /^\/contacts\/[^/]+\/conversations\/?$/.test(rest)) {
      const phone = digits(decodeURIComponent(rest.match(/^\/contacts\/([^/]+)/)![1]));
      const { data: conversations, error } = await sb.from("whatsapp_conversations")
        .select("id, contact_phone, contact_name, status, last_message_preview, last_message_at, unread_count")
        .eq("inbox_id", inbox.id).eq("contact_phone", phone).limit(1);
      if (error) throw error;
      const conversation = conversations?.[0];
      return json({ payload: conversation ? [{
        id: Number(phone), uuid: conversation.id, inbox_id: Number(secrets.chcallInboxId),
        status: conversation.status || "open", contact_id: phone,
        meta: { sender: { id: phone, name: conversation.contact_name || phone, phone_number: phone } },
        last_message: conversation.last_message_preview || "", timestamp: conversation.last_message_at || null,
        unread_count: conversation.unread_count || 0,
      }] : [] });
    }
    if (req.method === "GET" && /^\/contacts\/search\/?$/.test(rest)) {
      const query = String(url.searchParams.get("q") || "").trim();
      const phone = digits(query);
      let request = sb.from("whatsapp_conversations").select("contact_phone, contact_name").eq("inbox_id", inbox.id).limit(20);
      if (phone) request = request.ilike("contact_phone", "%" + phone + "%");
      else if (query) request = request.ilike("contact_name", "%" + query.replace(/[%,]/g, "") + "%");
      else return json({ payload: [] });
      const { data: contacts, error } = await request;
      if (error) throw error;
      const unique = new Map<string, any>();
      for (const contact of contacts || []) {
        const number = String(contact.contact_phone || "");
        if (number && !unique.has(number)) unique.set(number, {
          id: number, name: contact.contact_name || number, phone_number: number, identifier: number,
        });
      }
      return json({ payload: [...unique.values()] });
    }
    const historyMatch = rest.match(/^\/conversations\/([^/]+)\/messages\/?$/);
    if (req.method === "GET" && historyMatch) {
      const phone = digits(decodeURIComponent(historyMatch[1]));
      if (phone.length < 8 || phone.length > 15) return json({ payload: [] });
      const { data: conversations, error: conversationError } = await sb.from("whatsapp_conversations")
        .select("id").eq("inbox_id", inbox.id).eq("contact_phone", phone).limit(1);
      if (conversationError) throw conversationError;
      const conversation = conversations?.[0];
      if (!conversation) return json({ payload: [] });
      const { data: messages, error: messagesError } = await sb.from("whatsapp_messages")
        .select("id, direction, content, media_url, media_type, media_mime, media_name, status, external_message_id, created_at")
        .eq("conversation_id", conversation.id).order("created_at", { ascending: true }).limit(100);
      if (messagesError) throw messagesError;
      const payload = await Promise.all((messages || []).map(async (message: any) => {
        let mediaUrl = message.media_url || null;
        const storagePrefix = "storage://" + CHCALL_MEDIA_BUCKET + "/";
        if (typeof mediaUrl === "string" && mediaUrl.startsWith(storagePrefix)) {
          const objectPath = mediaUrl.slice(storagePrefix.length);
          const { data: signed, error: signedError } = await sb.storage.from(CHCALL_MEDIA_BUCKET).createSignedUrl(objectPath, 3600);
          if (signedError) console.error("[chcall-chatwoot] signed URL:", signedError.message);
          mediaUrl = signed?.signedUrl || null;
        }
        return {
          id: message.external_message_id || message.id,
          content: message.content || "",
          message_type: message.direction === "out" ? 1 : 0,
          created_at: Math.floor(new Date(message.created_at).getTime() / 1000),
          status: message.status,
          attachments: mediaUrl ? [{
            data_url: mediaUrl, file_url: mediaUrl, file_type: message.media_type,
            content_type: message.media_mime, file_name: message.media_name,
          }] : [],
        };
      }));
      return json({ payload });
    }
    return json(publicMatch ? {} : { payload: [], data: [] });
  } catch (error) {
    console.error("[chcall-chatwoot] erro:", error);
    return json({ error: error instanceof Error ? error.message : "internal error" }, 500);
  }
}));
