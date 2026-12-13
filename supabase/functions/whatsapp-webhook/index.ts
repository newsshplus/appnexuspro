import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Webhook para receber mensagens do WhatsApp via Evolution API
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets, inboxMatchesSecret } from "../_shared/inbox-secrets.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function verifyMetaSignature(rawBody: string, signature: string | null, appSecret: string): Promise<boolean> {
  if (!signature?.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return constantTimeEqual(signature.slice(7).toLowerCase(), hex);
}

function metaMessageContent(message: any): { content: string; mediaType: string | null; mediaMime: string | null; mediaName: string | null } {
  const type = String(message?.type || "");
  const node = message?.[type] || {};
  const content = type === "text" ? node.body
    : type === "interactive" ? (node.button_reply?.title || node.list_reply?.title || "[interação]")
    : type === "button" ? (node.text || "[botão]")
    : type === "location" ? "[localização]"
    : type === "contacts" ? "[contacto]"
    : type === "reaction" ? (node.emoji || "[reação]")
    : ["image", "audio", "video", "document", "sticker"].includes(type)
      ? (node.caption || `[${type === "sticker" ? "sticker" : type}]`)
      : "[mensagem]";
  const mediaType = ["image", "audio", "video", "document", "sticker"].includes(type)
    ? (type === "sticker" ? "image" : type) : null;
  return {
    content: String(content || "[mensagem]"),
    mediaType,
    mediaMime: node.mime_type || null,
    mediaName: node.filename || null,
  };
}

async function processMetaPayload(sb: any, inbox: any, secrets: any, payload: any): Promise<{ processed: number }> {
  if (payload?.object !== "whatsapp_business_account" || !Array.isArray(payload?.entry)) {
    throw new Error("Payload Meta WhatsApp inválido.");
  }
  let processed = 0;
  for (const entry of payload.entry) {
    for (const change of entry?.changes || []) {
      if (change?.field !== "messages") continue;
      const value = change.value || {};
      const phoneNumberId = String(value.metadata?.phone_number_id || "");
      if (!phoneNumberId || phoneNumberId !== secrets.metaPhoneNumberId) {
        throw new Error("O Phone Number ID do evento não corresponde a esta caixa.");
      }
      const contacts = new Map<string, string>(
        (value.contacts || []).map((contact: any) => [String(contact.wa_id || ""), String(contact.profile?.name || "")]),
      );

      for (const statusUpdate of value.statuses || []) {
        const id = statusUpdate?.id;
        const status = String(statusUpdate?.status || "").toLowerCase();
        if (!id || !["sent", "delivered", "read", "failed"].includes(status)) continue;
        const { data: current } = await sb.from("whatsapp_messages")
          .select("status").eq("external_message_id", id).maybeSingle();
        const rank: Record<string, number> = { failed: 0, sent: 1, delivered: 2, read: 3 };
        if (current && (rank[status] ?? -1) > (rank[current.status] ?? -1)) {
          await sb.from("whatsapp_messages").update({ status }).eq("external_message_id", id);
        }
        processed++;
      }

      for (const message of value.messages || []) {
        const externalId = String(message?.id || "");
        const phone = digitsOnly(String(message?.from || ""));
        if (!externalId || !phone) continue;
        const contactName = contacts.get(String(message.from)) || "";
        const normalized = metaMessageContent(message);
        const timestamp = Number(message.timestamp);
        const createdAt = new Date((Number.isFinite(timestamp) && timestamp > 0 ? timestamp : Date.now() / 1000) * 1000).toISOString();
        const { data: conversation, error: conversationError } = await sb.from("whatsapp_conversations")
          .upsert({
            organization_id: inbox.organization_id,
            inbox_id: inbox.id,
            contact_phone: phone,
            ...(contactName ? { contact_name: contactName } : {}),
            status: "open",
          }, { onConflict: "inbox_id,contact_phone" })
          .select().single();
        if (conversationError || !conversation) {
          console.error("[whatsapp-webhook] falha ao criar/obter conversa Meta:", conversationError);
          continue;
        }
        const { error: messageError } = await sb.from("whatsapp_messages").upsert({
          conversation_id: conversation.id,
          inbox_id: inbox.id,
          organization_id: inbox.organization_id,
          direction: "in",
          content: normalized.content,
          media_type: normalized.mediaType,
          media_mime: normalized.mediaMime,
          media_name: normalized.mediaName,
          external_message_id: externalId,
          status: "received",
          created_at: createdAt,
        }, { onConflict: "external_message_id", ignoreDuplicates: true });
        if (messageError) console.error("[whatsapp-webhook] falha ao gravar mensagem Meta:", messageError);
        else processed++;
      }
    }
  }
  return { processed };
}

serve(withAuth("public", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    const inboxId = url.searchParams.get("inbox");
    const secret = url.searchParams.get("secret");

    if (!inboxId || !secret) {
      return new Response(JSON.stringify({ error: "inbox e secret são obrigatórios" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Valida inbox e secret (segredos ficam em whatsapp_inbox_secrets; colunas antigas só como reserva)
    const inbox = await inboxMatchesSecret(supabase, inboxId, secret);

    if (!inbox) {
      return new Response(JSON.stringify({ error: "inbox inválido" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (inbox.provider === "meta_cloud_api") {
      const secrets = await getInboxSecrets(supabase, inbox);
      if (req.method === "GET") {
        const mode = url.searchParams.get("hub.mode");
        const verifyToken = url.searchParams.get("hub.verify_token") || "";
        const challenge = url.searchParams.get("hub.challenge");
        if (mode !== "subscribe" || !challenge || !constantTimeEqual(verifyToken, secret)) {
          return new Response("Forbidden", { status: 403, headers: corsHeaders });
        }
        return new Response(challenge, { status: 200, headers: { ...corsHeaders, "Content-Type": "text/plain" } });
      }
      if (req.method !== "POST") return jsonResponse({ error: "Método não suportado." }, 405);
      if (!secrets.metaAppSecret) return jsonResponse({ error: "App Secret da Meta não configurado nesta caixa." }, 503);
      const rawBody = await req.text();
      const validSignature = await verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"), secrets.metaAppSecret);
      if (!validSignature) return jsonResponse({ error: "Assinatura Meta inválida." }, 401);
      let payload: any;
      try { payload = JSON.parse(rawBody); } catch { return jsonResponse({ error: "JSON Meta inválido." }, 400); }
      const result = await processMetaPayload(supabase, inbox, secrets, payload);
      await supabase.from("whatsapp_inboxes").update({ status: "connected" }).eq("id", inboxId);
      return jsonResponse({ ok: true, provider: "meta_cloud_api", ...result });
    }

    const body = await req.json();
    // Normaliza o nome do evento (MESSAGES_UPSERT / messages.upsert) e aceita o segredo também por cabeçalho.
    const event = String(body.event || body.type || "").toLowerCase().replace(/_/g, ".");

    // Evento de atualização de status da conexão / QR Code
    if (event === "connection.update" || event === "qrcode.updated") {
      const d = body.data || {};
      if (event === "connection.update") {
        const state = d.state || d.connection;
        if (state === "open") {
          const jid = d.wuid || d.user?.id || d.me?.id || "";
          await supabase.from("whatsapp_inboxes")
            .update({ status: "connected", qr_code: null, ...(jid ? { phone_number: String(jid).split(/[@:]/)[0] } : {}) }).eq("id", inboxId);
        } else if (state === "close") {
          await supabase.from("whatsapp_inboxes").update({ status: "disconnected" }).eq("id", inboxId);
        } else if (state === "connecting") {
          await supabase.from("whatsapp_inboxes").update({ status: "connecting" }).eq("id", inboxId);
        }
      } else {
        const qr = typeof d.qrcode === "string" ? d.qrcode : (d.qrcode?.base64 || d.base64 || null);
        if (qr) await supabase.from("whatsapp_inboxes").update({ status: "connecting", qr_code: qr }).eq("id", inboxId);
      }
      return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Atualização de status de mensagens enviadas (entregue / lida).
    if (event === "messages.update") {
      const updates = Array.isArray(body.data) ? body.data : [body.data];
      const rank: Record<string, number> = { failed: 0, sent: 1, delivered: 2, read: 3 };
      for (const u of updates) {
        const id = u?.keyId || u?.key?.id;
        const raw = String(u?.status ?? u?.update?.status ?? "").toUpperCase();
        const status = raw.includes("READ") || raw === "4" || raw === "5" ? "read"
          : raw.includes("DELIVER") || raw === "3" ? "delivered"
          : raw.includes("SERVER") || raw === "2" ? "sent" : null;
        if (!id || !status) continue;
        const { data: cur } = await supabase.from("whatsapp_messages").select("status").eq("external_message_id", id).maybeSingle();
        if (cur && (rank[status] ?? 0) > (rank[cur.status] ?? 0)) {
          await supabase.from("whatsapp_messages").update({ status }).eq("external_message_id", id);
        }
      }
      return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Evento de mensagem (recebida ou enviada pelo celular do dono da caixa)
    if (event === "messages.upsert") {
      const messages = body.data?.messages || (Array.isArray(body.data) ? body.data : [body.data]);

      for (const msg of messages) {
        if (!msg) continue;
        const fromMe = !!msg.key?.fromMe;
        const remoteJid = msg.key?.remoteJid || "";
        if (remoteJid.endsWith("@g.us") || remoteJid === "status@broadcast") continue; // grupos/status fora do CRM

        const phone = digitsOnly(remoteJid.replace(/@.*$/, ""));
        if (!phone) continue;
        const pushName = fromMe ? "" : (msg.pushName || "");
        const m = msg.message || {};
        const messageContent = m.conversation ||
                              m.extendedTextMessage?.text ||
                              m.imageMessage?.caption ||
                              m.videoMessage?.caption ||
                              m.documentMessage?.caption ||
                              (m.audioMessage ? "[áudio]" : m.imageMessage ? "[imagem]" : m.videoMessage ? "[vídeo]" : m.documentMessage ? "[documento]" : "[mídia]");

        const mediaType = m.imageMessage ? "image" :
                         m.videoMessage ? "video" :
                         m.audioMessage ? "audio" :
                         m.documentMessage ? "document" : null;
        const mediaNode = m.imageMessage || m.videoMessage || m.audioMessage || m.documentMessage;

        const externalId = msg.key?.id;
        if (!externalId) continue;
        const ts = new Date((Number(msg.messageTimestamp) || Date.now() / 1000) * 1000).toISOString();

        // Reutiliza a conversa; só grava o nome quando o contato realmente enviou um (não apaga o existente).
        const { data: conversation } = await supabase
          .from("whatsapp_conversations")
          .upsert({
            organization_id: inbox.organization_id,
            inbox_id: inboxId,
            contact_phone: phone,
            ...(pushName ? { contact_name: pushName } : {}),
            status: "open",
          }, { onConflict: "inbox_id,contact_phone" })
          .select()
          .single();
        if (!conversation) continue;

        // O gatilho do banco atualiza prévia/horário e soma não lidas só para direction='in'.
        // Duplicata (ex.: eco de mensagem enviada pelo sistema) é ignorada pelo UNIQUE.
        await supabase
          .from("whatsapp_messages")
          .upsert({
            conversation_id: conversation.id,
            inbox_id: inboxId,
            organization_id: inbox.organization_id,
            direction: fromMe ? "out" : "in",
            content: messageContent,
            media_type: mediaType,
            media_mime: mediaNode?.mimetype || null,
            media_name: m.documentMessage?.fileName || null,
            external_message_id: externalId,
            status: fromMe ? "sent" : "received",
            created_at: ts,
          }, { onConflict: "external_message_id", ignoreDuplicates: true });
      }
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("Webhook error:", e);
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
