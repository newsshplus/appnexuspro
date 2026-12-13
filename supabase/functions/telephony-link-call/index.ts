import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { actorFromRequest, adminClient, audit, isAdmin, json } from "../_shared/telephony-private.ts";

const digits = (value: string) => value.replace(/\D/g, "");

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const sb = adminClient();
  const actor = await actorFromRequest(req, sb);
  if (!actor) return json({ error: "Sessão de utilizador inválida." }, 401);
  const body = await req.json().catch(() => null);
  const callId = String(body?.call_session_id ?? "");
  const conversationId = String(body?.conversation_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(callId) || !/^[0-9a-f-]{36}$/i.test(conversationId)) {
    return json({ error: "Chamada ou conversa inválida." }, 400);
  }
  const { data: call } = await sb.from("nexuspro_telephony_call_sessions")
    .select("id, assigned_user_id, status, remote_party, whatsapp_conversation_id")
    .eq("id", callId).maybeSingle();
  if (!call) return json({ error: "Chamada não encontrada." }, 404);
  if (call.assigned_user_id !== actor.id) return json({ error: "Só o vendedor responsável pode associar esta chamada." }, 403);
  if (["failed", "cancelled", "missed"].includes(call.status)) {
    return json({ error: "Não é possível associar uma chamada falhada, cancelada ou não atendida." }, 409);
  }
  if (call.whatsapp_conversation_id && call.whatsapp_conversation_id !== conversationId) {
    return json({ error: "Esta chamada já está associada a outra conversa." }, 409);
  }
  const { data: conversation } = await sb.from("whatsapp_conversations")
    .select("id, inbox_id, contact_phone, assigned_to").eq("id", conversationId).maybeSingle();
  if (!conversation) return json({ error: "Conversa não encontrada." }, 404);
  const admin = await isAdmin(sb, actor.id);
  if (!admin) {
    const { data: permission } = await sb.from("whatsapp_inbox_permissions")
      .select("inbox_id").eq("user_id", actor.id).eq("inbox_id", conversation.inbox_id).maybeSingle();
    if (!permission) return json({ error: "Não tens acesso a esta caixa de entrada." }, 403);
    if (conversation.assigned_to && conversation.assigned_to !== actor.id) {
      return json({ error: "Esta conversa está atribuída a outro vendedor." }, 403);
    }
  }
  const remoteDigits = digits(String(call.remote_party ?? ""));
  const contactDigits = digits(String(conversation.contact_phone ?? ""));
  if (!remoteDigits || !contactDigits || remoteDigits !== contactDigits) {
    return json({ error: "O número da chamada não coincide exactamente com o contacto desta conversa." }, 409);
  }
  if (call.whatsapp_conversation_id === conversationId) return json({ ok: true, already_linked: true });
  const { data: linked, error } = await sb.from("nexuspro_telephony_call_sessions")
    .update({ whatsapp_conversation_id: conversationId })
    .eq("id", callId).eq("assigned_user_id", actor.id).is("whatsapp_conversation_id", null)
    .select("id").maybeSingle();
  if (error) return json({ error: "Não foi possível associar a chamada à conversa." }, 500);
  if (!linked) return json({ error: "A chamada já foi associada ou alterada por outra operação." }, 409);
  await audit(sb, actor.id, "call.linked_to_whatsapp_conversation", {
    call_session_id: callId, whatsapp_conversation_id: conversationId, inbox_id: conversation.inbox_id,
  });
  return json({ ok: true });
}));
