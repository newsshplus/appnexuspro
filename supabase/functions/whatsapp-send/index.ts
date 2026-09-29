// Função para enviar mensagens WhatsApp via Evolution API
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { inbox_id, conversation_id, content, media_url, media_type } = await req.json();

    if (!inbox_id || !conversation_id || !content) {
      return new Response(JSON.stringify({ error: "inbox_id, conversation_id e content são obrigatórios" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Busca configuração da inbox
    const { data: inbox } = await supabase
      .from("whatsapp_inboxes")
      .select("*")
      .eq("id", inbox_id)
      .single();

    if (!inbox) {
      return new Response(JSON.stringify({ error: "Inbox não encontrada" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Busca conversa
    const { data: conversation } = await supabase
      .from("whatsapp_conversations")
      .select("*")
      .eq("id", conversation_id)
      .single();

    if (!conversation) {
      return new Response(JSON.stringify({ error: "Conversa não encontrada" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Envia via Evolution API
    const phone = conversation.contact_phone;
    const endpoint = `${inbox.evolution_api_url}/message/sendText/${inbox.instance_name}`;

    const sendResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": inbox.evolution_api_key,
      },
      body: JSON.stringify({
        number: phone,
        text: content,
      }),
    });

    const sendData = await sendResponse.json();
    const externalId = sendData?.key?.id || sendData?.messageId;

    // Salva mensagem no banco
    const { data: message, error: msgError } = await supabase
      .from("whatsapp_messages")
      .insert({
        conversation_id: conversation.id,
        inbox_id: inbox.id,
        organization_id: inbox.organization_id,
        direction: "out",
        content,
        media_url: media_url || null,
        media_type: media_type || null,
        external_message_id: externalId,
        status: sendResponse.ok ? "sent" : "failed",
      })
      .select()
      .single();

    if (msgError) {
      console.error("Erro ao salvar mensagem:", msgError);
    }

    // Atualiza contador de não lidas para zero quando enviamos mensagem
    await supabase
      .from("whatsapp_conversations")
      .update({ unread_count: 0 })
      .eq("id", conversation.id);

    return new Response(JSON.stringify({
      ok: sendResponse.ok,
      message_id: message?.id,
      external_id: externalId,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("Send error:", e);
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
