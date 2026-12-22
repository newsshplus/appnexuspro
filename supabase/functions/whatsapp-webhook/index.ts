import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Webhook universal para receber eventos de Evolution API e Meta Cloud API
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets, inboxMatchesSecret } from "../_shared/inbox-secrets.ts";
import { constantTimeEqual, normalizeMetaMessage, verifyMetaSignature } from "../_shared/whatsapp-meta-webhook.ts";
import { storeInboundMedia } from "../_shared/whatsapp-media.ts";
import { adFromContext, buttonReplyFrom, withAdBlock } from "../_shared/chatbot-flow.ts";
import { quotedFrom } from "../_shared/bot-sale.ts";
import { linkQuoted } from "../_shared/quoted-message.ts";
import { handleSurveyReply } from "../_shared/postsale.ts";
import { recordWhatsAppMetric } from "../_shared/whatsapp-telemetry.ts";
import { normalizeAstraWebhook } from "../_shared/whatsapp-astracall-webhook.ts";
import { normalizeGoEvolutionWebhook } from "../_shared/whatsapp-go-evolution-webhook.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

async function triggerChatbot(inboxId: string, conversationId: string, inboundMessageId: string): Promise<void> {
  const baseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!baseUrl || !serviceKey) return;
  try {
    const response = await fetch(`${baseUrl}/functions/v1/whatsapp-chatbot`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ inbox_id: inboxId, conversation_id: conversationId, inbound_message_id: inboundMessageId }),
      signal: AbortSignal.timeout(58000),
    });
    if (!response.ok) console.error("[whatsapp-webhook] chatbot não concluiu:", response.status, await response.text());
  } catch (error) {
    console.error("[whatsapp-webhook] falha ao acionar chatbot:", error);
  }
}

async function scheduleChatbot(inboxId: string, conversationId: string, inboundMessageId: string): Promise<void> {
  // Resposta à pesquisa de pós-venda (nota 1-5): tratada aqui, sem acionar o chatbot.
  try {
    const sbSurvey = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (await handleSurveyReply(sbSurvey, inboxId, conversationId, inboundMessageId)) return;
  } catch (e) { console.error("[whatsapp-webhook] pós-venda", e); }
  const task = triggerChatbot(inboxId, conversationId, inboundMessageId);
  const runtime = (globalThis as any).EdgeRuntime;
  if (typeof runtime?.waitUntil === "function") runtime.waitUntil(task);
  else await task;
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
        const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };
        if (current && (rank[status] ?? -1) > (rank[current.status] ?? -1)) {
          await sb.from("whatsapp_messages").update({ status }).eq("external_message_id", id);
          const { data: metricMessage } = await sb.from("whatsapp_messages").select("id, inbox_id, conversation_id, organization_id").eq("external_message_id", id).maybeSingle();
          if (metricMessage) await recordWhatsAppMetric(sb, {
            organizationId: metricMessage.organization_id, inboxId: metricMessage.inbox_id, conversationId: metricMessage.conversation_id,
            messageId: metricMessage.id, eventType: "message_" + status, eventKey: "message_" + status + ":" + id,
            provider: "meta_cloud_api",
          });
        }
        processed++;
      }

      for (const message of value.messages || []) {
        const externalId = String(message?.id || "");
        const phone = digitsOnly(String(message?.from || ""));
        if (!externalId || !phone) continue;
        const contactName = contacts.get(String(message.from)) || "";
        const normalized = normalizeMetaMessage(message);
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
        const { data: savedMessage, error: messageError } = await sb.from("whatsapp_messages").upsert({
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
        }, { onConflict: "external_message_id", ignoreDuplicates: true }).select("id").maybeSingle();
        if (messageError) console.error("[whatsapp-webhook] falha ao gravar mensagem Meta:", messageError);
        else if (savedMessage?.id) {
          processed++;
          await recordWhatsAppMetric(sb, {
            organizationId: inbox.organization_id, inboxId: inbox.id, conversationId: conversation.id,
            messageId: savedMessage.id, eventType: "inbound_received", eventKey: "inbound_received:" + savedMessage.id,
            provider: inbox.provider, occurredAt: createdAt,
          });
          const mediaId = message?.[message?.type]?.id;
          if (normalized.mediaType && mediaId) await storeInboundMedia(sb, inbox, secrets, savedMessage.id, { mediaId: String(mediaId), mime: normalized.mediaMime });
          await linkQuoted(sb, conversation.id, savedMessage.id, quotedFrom(message));
          await scheduleChatbot(inbox.id, conversation.id, savedMessage.id);
        }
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
      // O callback da Meta é único por aplicação. A inbox presente na URL
      // funciona como âncora de verificação; depois distribuímos cada change
      // para a inbox correspondente ao phone_number_id, desde que use o mesmo
      // App Secret. Assim vários números da mesma aplicação partilham o callback.
      const { data: metaInboxes, error: inboxesError } = await supabase
        .from("whatsapp_inboxes")
        .select("*")
        .eq("provider", "meta_cloud_api");
      if (inboxesError || !metaInboxes?.length) {
        return jsonResponse({ error: "Não foi possível localizar as caixas Meta associadas." }, 503);
      }

      let processed = 0;
      let inboxesProcessed = 0;
      for (const candidate of metaInboxes) {
        const candidateSecrets = await getInboxSecrets(supabase, candidate);
        if (!candidateSecrets.metaPhoneNumberId || !candidateSecrets.metaAppSecret ||
            candidateSecrets.metaAppSecret !== secrets.metaAppSecret) continue;

        const matchingEntries = (payload.entry || []).map((entry: any) => ({
          ...entry,
          changes: (entry.changes || []).filter((change: any) =>
            change?.field === "messages" &&
            String(change.value?.metadata?.phone_number_id || "") === candidateSecrets.metaPhoneNumberId
          ),
        })).filter((entry: any) => entry.changes.length > 0);

        if (!matchingEntries.length) continue;
        const result = await processMetaPayload(supabase, candidate, candidateSecrets, {
          ...payload,
          entry: matchingEntries,
        });
        processed += result.processed;
        inboxesProcessed++;
        await supabase.from("whatsapp_inboxes").update({ status: "connected" }).eq("id", candidate.id);
      }

      return jsonResponse({
        ok: true,
        provider: "meta_cloud_api",
        processed,
        inboxes_processed: inboxesProcessed,
      });
    }

    let body = await req.json();
    if (inbox.provider === "go_evolution_api") {
      const go = normalizeGoEvolutionWebhook(body);
      if (go.kind === "connection") {
        const status = go.state === "open" ? "connected" : go.state === "close" ? "disconnected" : "connecting";
        await supabase.from("whatsapp_inboxes").update({ status, ...(status === "connected" ? { qr_code: null } : {}) }).eq("id", inboxId);
        return jsonResponse({ ok: true, provider: "go_evolution_api", event: "connection" });
      }
      if (go.kind === "qr") {
        await supabase.from("whatsapp_inboxes").update({ status: "connecting", qr_code: go.value }).eq("id", inboxId);
        return jsonResponse({ ok: true, provider: "go_evolution_api", event: "qr" });
      }
      if (go.kind === "reaction" || go.kind === "ignore") {
        return jsonResponse({ ok: true, provider: "go_evolution_api", ignored: true });
      }
      if (go.kind === "status") {
        body = { event: "messages.update", data: go.updates.map(update => ({
          key: { id: update.id },
          status: update.status === "read" ? "READ" : update.status === "delivered" ? "DELIVERED" : "SERVER",
        })) };
      } else if (go.kind === "message") {
        const message = go.message;
        const mediaNode = message.mediaType ? {
          mimetype: message.mediaMime,
          fileName: message.mediaName,
          url: message.mediaUrl,
          base64: message.mediaBase64,
        } : null;
        const messagePayload: Record<string, unknown> = message.mediaType === "image" ? { imageMessage: { ...mediaNode, caption: message.text } }
          : message.mediaType === "video" ? { videoMessage: { ...mediaNode, caption: message.text } }
          : message.mediaType === "audio" ? { audioMessage: mediaNode }
          : message.mediaType === "document" ? { documentMessage: { ...mediaNode, caption: message.text } }
          : { conversation: message.text };
        body = { event: "messages.upsert", data: { messages: [{
          key: { id: message.id, remoteJid: message.chat, fromMe: message.fromMe },
          pushName: message.pushName,
          messageTimestamp: message.timestamp,
          message: messagePayload,
          quoted: message.quoted,
        }] } };
      }
    }

    // AstraCall envia eventos nativos { session, event, data }; converte-os para o
    // contrato interno do webhook sem alterar o caminho Evolution já existente.
    // CHCall sem a integração Chatwoot recebe os mesmos eventos por aqui (com ela, chegam por chcall-chatwoot e não podem duplicar).
    const chcallNative = inbox.provider === "chcall_api" && (await getInboxSecrets(supabase, inbox)).chcallEnabled !== true && normalizeAstraWebhook(body).kind !== "ignore";
    if (inbox.provider === "astracall_api" || chcallNative) {
      const astra = normalizeAstraWebhook(body);
      if (astra.kind === "connection") {
        const status = astra.state === "open" ? "connected" : astra.state === "close" ? "disconnected" : "connecting";
        await supabase.from("whatsapp_inboxes").update({ status, ...(status === "connected" ? { qr_code: null } : {}) }).eq("id", inboxId);
        return jsonResponse({ ok: true, provider: "astracall_api", event: "connection" });
      }
      if (astra.kind === "qr") {
        await supabase.from("whatsapp_inboxes").update({ status: "connecting", qr_code: astra.value }).eq("id", inboxId);
        return jsonResponse({ ok: true, provider: "astracall_api", event: "qr" });
      }
      if (astra.kind === "reaction" || astra.kind === "ignore") {
        return jsonResponse({ ok: true, provider: "astracall_api", ignored: true });
      }
      if (astra.kind === "status") {
        body = { event: "messages.update", data: astra.updates.map(update => ({
          key: { id: update.id },
          status: update.status === "read" ? "READ" : update.status === "delivered" ? "DELIVERED" : "SERVER",
        })) };
      } else if (astra.kind === "message") {
        const message = astra.message;
        const mediaNode = message.mediaType ? {
          mimetype: message.mediaMime,
          fileName: message.mediaName,
          url: message.mediaUrl,
          base64: message.mediaBase64,
        } : null;
        const messagePayload: Record<string, unknown> = message.mediaType === "image" ? { imageMessage: { ...mediaNode, caption: message.text } }
          : message.mediaType === "video" ? { videoMessage: { ...mediaNode, caption: message.text } }
          : message.mediaType === "audio" ? { audioMessage: mediaNode }
          : message.mediaType === "document" ? { documentMessage: { ...mediaNode, caption: message.text } }
          : { conversation: message.text };
        body = { event: "messages.upsert", data: { messages: [{
          key: { id: message.id, remoteJid: message.chat, fromMe: message.fromMe },
          pushName: message.pushName,
          messageTimestamp: message.timestamp > 1e12 ? Math.floor(message.timestamp / 1000) : message.timestamp,
          message: messagePayload,
          quoted: message.quoted,
        }] } };
      }
    }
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
          const { data: metricMessage } = await supabase.from("whatsapp_messages").select("id, inbox_id, conversation_id, organization_id").eq("external_message_id", id).maybeSingle();
          if (metricMessage) await recordWhatsAppMetric(supabase, {
            organizationId: metricMessage.organization_id, inboxId: metricMessage.inbox_id, conversationId: metricMessage.conversation_id,
            messageId: metricMessage.id, eventType: "message_" + status, eventKey: "message_" + status + ":" + id,
            provider: inbox.provider,
          });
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
        const messageText = buttonReplyFrom(m) || m.conversation ||
                              m.extendedTextMessage?.text ||
                              m.imageMessage?.caption ||
                              m.videoMessage?.caption ||
                              m.documentMessage?.caption ||
                              (m.audioMessage ? "[áudio]" : m.imageMessage ? "[imagem]" : m.videoMessage ? "[vídeo]" : m.documentMessage ? "[documento]" : m.stickerMessage ? "[sticker]" : m.locationMessage ? "[localização]" : m.contactMessage || m.contactsArrayMessage ? "[contato]" : "[mídia]");
        // Anúncio do Facebook/Instagram: título, texto e foto do anúncio entram junto da primeira mensagem.
        const messageContent = fromMe ? messageText : withAdBlock(messageText, adFromContext(m.extendedTextMessage, m.imageMessage, m.videoMessage, msg, m));

        const mediaType = m.imageMessage ? "image" :
                         m.videoMessage ? "video" :
                         m.audioMessage ? "audio" :
                         m.documentMessage ? "document" : null;
        const mediaNode = m.imageMessage || m.videoMessage || m.audioMessage || m.documentMessage || m.stickerMessage;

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
        const { data: savedMessage, error: saveError } = await supabase
          .from("whatsapp_messages")
          .upsert({
            conversation_id: conversation.id,
            inbox_id: inboxId,
            organization_id: inbox.organization_id,
            direction: fromMe ? "out" : "in",
            content: messageContent,
            media_type: mediaType,
            media_url: mediaNode?.url || mediaNode?.mediaUrl || null,
            media_mime: mediaNode?.mimetype || mediaNode?.mimeType || null,
            media_name: m.documentMessage?.fileName || m.stickerMessage?.fileName || null,
            external_message_id: externalId,
            status: fromMe ? "sent" : "received",
            created_at: ts,
          }, { onConflict: "external_message_id", ignoreDuplicates: true }).select("id").maybeSingle();
        if (saveError) console.error("[whatsapp-webhook] falha ao gravar mensagem Evolution:", saveError);
        else if (!fromMe && savedMessage?.id) {
          await recordWhatsAppMetric(supabase, {
            organizationId: inbox.organization_id, inboxId, conversationId: conversation.id,
            messageId: savedMessage.id, eventType: "inbound_received", eventKey: "inbound_received:" + savedMessage.id,
            provider: inbox.provider, occurredAt: ts,
          });
          if (mediaType && mediaNode) {
            await storeInboundMedia(supabase, inbox, await getInboxSecrets(supabase, inbox), savedMessage.id, {
              base64: mediaNode.base64 || m.base64 || msg.base64 || null, url: mediaNode.mediaUrl || m.mediaUrl || mediaNode.url || null,
              messageKey: msg.key, mime: mediaNode.mimetype || mediaNode.mimeType || null,
            });
          }
          await linkQuoted(supabase, conversation.id, savedMessage.id, msg.quoted ?? quotedFrom(m.extendedTextMessage, mediaNode, m, { contextInfo: msg.contextInfo }));
          await scheduleChatbot(inboxId, conversation.id, savedMessage.id);
        }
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
