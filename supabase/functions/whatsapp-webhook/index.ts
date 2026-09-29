// Webhook para receber mensagens do WhatsApp via Evolution API
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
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

    // Valida inbox e secret
    const { data: inbox } = await supabase
      .from("whatsapp_inboxes")
      .select("*")
      .eq("id", inboxId)
      .eq("webhook_secret", secret)
      .single();

    if (!inbox) {
      return new Response(JSON.stringify({ error: "inbox inválido" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const event = body.event || body.type;

    // Evento de atualização de status da conexão
    if (event === "connection.update" || event === "qrcode.updated") {
      if (event === "connection.update" && body.data?.state === "open") {
        await supabase
          .from("whatsapp_inboxes")
          .update({ status: "connected", qr_code: null, phone_number: body.data?.user?.id?.split("@")[0] })
          .eq("id", inboxId);
      } else if (event === "qrcode.updated" && body.data?.qrcode) {
        await supabase
          .from("whatsapp_inboxes")
          .update({ status: "connecting", qr_code: body.data.qrcode })
          .eq("id", inboxId);
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Evento de mensagem recebida
    if (event === "messages.upsert" || event === "MESSAGES_UPSERT") {
      const messages = body.data?.messages || (Array.isArray(body.data) ? body.data : [body.data]);

      for (const msg of messages) {
        if (!msg || msg.key?.fromMe) continue; // Ignora mensagens enviadas pelo próprio

        const remoteJid = msg.key?.remoteJid || "";
        const phone = remoteJid.replace(/@.*$/, "").replace(/\D/g, "");
        const pushName = msg.pushName || msg.key?.participant?.replace(/@.*$/, "") || "";
        const messageContent = msg.message?.conversation ||
                              msg.message?.extendedTextMessage?.text ||
                              msg.message?.imageMessage?.caption ||
                              msg.message?.videoMessage?.caption ||
                              "[mídia]";

        const mediaType = msg.message?.imageMessage ? "image" :
                         msg.message?.videoMessage ? "video" :
                         msg.message?.audioMessage ? "audio" :
                         msg.message?.documentMessage ? "document" : null;

        const externalId = msg.key?.id;

        // Upsert conversa
        const { data: conversation } = await supabase
          .from("whatsapp_conversations")
          .upsert({
            organization_id: inbox.organization_id,
            inbox_id: inboxId,
            contact_phone: phone,
            contact_name: pushName,
            last_message_at: new Date().toISOString(),
            last_message_preview: messageContent.substring(0, 100),
            status: "open",
            updated_at: new Date().toISOString(),
          }, { onConflict: "inbox_id,contact_phone" })
          .select()
          .single();

        if (conversation && externalId) {
          // Insere mensagem (ignora duplicatas via UNIQUE)
          await supabase
            .from("whatsapp_messages")
            .upsert({
              conversation_id: conversation.id,
              inbox_id: inboxId,
              organization_id: inbox.organization_id,
              direction: "in",
              content: messageContent,
              media_type: mediaType,
              external_message_id: externalId,
              status: "received",
              created_at: new Date((msg.messageTimestamp || Date.now()) * 1000).toISOString(),
            }, { onConflict: "external_message_id", ignoreDuplicates: true });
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
});
