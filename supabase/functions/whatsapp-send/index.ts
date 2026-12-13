import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Envio de mensagens WhatsApp pelo adapter selecionado na caixa de entrada.
// Aceita (inbox_id + conversation_id) OU (inbox_id + contact_phone): neste caso a
// conversa é criada/reutilizada — usado pelo PDV, carrinhos abandonados e modal de envio.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { normalizeBrPhone, digitsOnly } from "../_shared/phone.ts";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";
import { sendWhatsAppMessage } from "../_shared/whatsapp-provider.ts";
import { recordWhatsAppMetric } from "../_shared/whatsapp-telemetry.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Autenticação: só usuários logados com acesso à caixa podem enviar.
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: userData } = token ? await supabase.auth.getUser(token) : { data: { user: null } };
    const user = userData?.user;
    if (!user) return json({ error: "Não autenticado" }, 401);

    const { inbox_id, conversation_id, contact_phone, contact_name, content, media_url, media_type, media_name } =
      await req.json();

    if (!inbox_id || (!conversation_id && !contact_phone) || (!content && !media_url)) {
      return json({ error: "inbox_id, (conversation_id ou contact_phone) e content são obrigatórios" }, 400);
    }

    const { data: inbox } = await supabase.from("whatsapp_inboxes").select("*").eq("id", inbox_id).single();
    if (!inbox) return json({ error: "Inbox não encontrada" }, 404);

    const { data: isAdmin } = await supabase.from("user_roles").select("user_id").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    if (!isAdmin) {
      const { data: perm } = await supabase
        .from("whatsapp_inbox_permissions").select("inbox_id, can_send").eq("inbox_id", inbox_id).eq("user_id", user.id).maybeSingle();
      if (!perm || perm.can_send === false) return json({ error: "Sem permissão para usar esta caixa de entrada" }, 403);
    }

    if (inbox.status && inbox.status !== "connected") {
      return json({ error: "Esta caixa de WhatsApp não está conectada. Reconecte o QR Code e tente de novo." }, 409);
    }

    // Resolve/cria a conversa.
    let conversation: any = null;
    if (conversation_id) {
      const { data } = await supabase.from("whatsapp_conversations").select("*").eq("id", conversation_id).single();
      conversation = data;
      if (!conversation) return json({ error: "Conversa não encontrada" }, 404);
    } else {
      const phone = normalizeBrPhone(contact_phone);
      if (phone.length < 12) return json({ error: "Telefone inválido. Use DDD + número." }, 400);
      const { data, error } = await supabase
        .from("whatsapp_conversations")
        .upsert(
          {
            organization_id: inbox.organization_id,
            inbox_id: inbox.id,
            contact_phone: phone,
            ...(contact_name ? { contact_name } : {}),
            status: "open",
          },
          { onConflict: "inbox_id,contact_phone" },
        )
        .select()
        .single();
      if (error || !data) return json({ error: `Falha ao criar conversa: ${error?.message}` }, 500);
      conversation = data;
    }

    // Reserva/valida o proprietário antes de chamar o provider externo.
    // Evita enviar uma mensagem que depois seria recusada pelo trigger do banco.
    const { data: ownershipCheck, error: ownershipError } = await supabase.rpc("crm_authorize_whatsapp_send", {
      _conversation_id: conversation.id,
      _actor_user_id: user.id,
    });
    if (ownershipError) {
      console.error("[whatsapp-send] falha ao validar a carteira CRM:", ownershipError);
      return json({ error: "Não foi possível validar o responsável deste contacto. Tente novamente." }, 503);
    }
    if (!ownershipCheck?.ok) {
      return json({ error: ownershipCheck?.error || "Este contacto não está disponível para a sua carteira." }, 403);
    }

    // Verifica e reserva a carteira antes do envio externo, evitando mensagens
    // enviadas ao provider mas recusadas depois pelo controlo de propriedade.
    const { data: crmAuthorization, error: crmAuthorizationError } = await supabase.rpc("crm_authorize_whatsapp_send", {
      _conversation_id: conversation.id,
      _actor_user_id: user.id,
    });
    if (crmAuthorizationError) {
      console.error("[whatsapp-send] validação CRM falhou:", crmAuthorizationError);
      return json({ error: "Não foi possível validar o responsável deste contacto. Tente novamente." }, 503);
    }
    if (!crmAuthorization?.ok) {
      return json({ error: crmAuthorization?.error || "Este contacto não está disponível para a sua carteira." }, 403);
    }

    const secrets = await getInboxSecrets(supabase, inbox);
    const number = digitsOnly(conversation.contact_phone);
    const sendResponse = await sendWhatsAppMessage({
      provider: inbox.provider || "evolution_api",
      inbox,
      secrets,
      phone: number,
      content: content || "",
      mediaUrl: media_url || null,
      mediaType: media_type || null,
      mediaName: media_name || null,
    });
    const sendData = await sendResponse.clone().json().catch(() => ({}));
    const externalId = sendData?.key?.id || sendData?.messageId || sendData?.messages?.[0]?.id || null;

    const { data: message, error: msgError } = await supabase
      .from("whatsapp_messages")
      .insert({
        conversation_id: conversation.id,
        inbox_id: inbox.id,
        organization_id: inbox.organization_id,
        direction: "out",
        content: content || null,
        media_url: media_url && !String(media_url).startsWith("data:") ? media_url : null,
        media_type: media_type || null,
        media_name: media_name || null,
        external_message_id: externalId,
        status: sendResponse.ok ? "sent" : "failed",
        sent_by: user.id,
      })
      .select()
      .single();
    if (msgError) console.error("Erro ao salvar mensagem:", msgError);
    else if (message?.id && sendResponse.ok) {
      await recordWhatsAppMetric(supabase, {
        organizationId: inbox.organization_id, inboxId: inbox.id, conversationId: conversation.id,
        messageId: message.id, eventType: "human_sent", eventKey: "human_sent:" + message.id,
        provider: inbox.provider, actorUserId: user.id,
      });
    }

    await supabase.from("whatsapp_conversations").update({ unread_count: 0 }).eq("id", conversation.id);

    if (!sendResponse.ok) {
      const detail = sendData?.response?.message || sendData?.message || sendData?.error || `HTTP ${sendResponse.status}`;
      return json({ ok: false, error: `WhatsApp recusou o envio: ${JSON.stringify(detail).slice(0, 200)}`, message_id: message?.id }, 502);
    }

    return json({ ok: true, message_id: message?.id, external_id: externalId, conversation_id: conversation.id });
  } catch (e) {
    console.error("Send error:", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
