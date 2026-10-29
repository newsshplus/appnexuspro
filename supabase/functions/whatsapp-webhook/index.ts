import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Webhook para receber mensagens do WhatsApp via Evolution API
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digitsOnly } from "../_shared/phone.ts";
import { inboxMatchesSecret } from "../_shared/inbox-secrets.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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
