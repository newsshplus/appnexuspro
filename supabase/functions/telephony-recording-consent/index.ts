import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { actorFromRequest, adminClient, audit, json } from "../_shared/telephony-private.ts";

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const sb = adminClient();
  const actor = await actorFromRequest(req, sb);
  if (!actor) return json({ error: "Sessão de utilizador inválida." }, 401);
  const body = await req.json().catch(() => null);
  const callId = String(body?.call_session_id ?? "");
  const action = String(body?.action ?? "");
  const participant = String(body?.participant ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return json({ error: "Chamada inválida." }, 400);
  if (!["present_notice", "grant", "refuse", "withdraw"].includes(action)) return json({ error: "Acção inválida." }, 400);
  if (action !== "present_notice" && !["caller", "callee"].includes(participant)) {
    return json({ error: "Indique qual dos dois participantes está a responder." }, 400);
  }
  if (action === "present_notice" && body?.notice_read !== true) {
    return json({ error: "Confirme que comunicou o aviso aos dois participantes antes de o registar." }, 400);
  }
  const { data: call } = await sb.from("nexuspro_telephony_call_sessions")
    .select("id, assigned_user_id, status").eq("id", callId).maybeSingle();
  if (!call) return json({ error: "Chamada não encontrada." }, 404);
  if (call.assigned_user_id !== actor.id) return json({ error: "Só o vendedor responsável pode registar o consentimento." }, 403);
  if (["present_notice", "grant"].includes(action) && ["completed", "failed", "cancelled", "missed"].includes(call.status)) {
    return json({ error: "O consentimento tem de ser tratado antes de a chamada terminar." }, 409);
  }
  const { data: policy } = await sb.from("nexuspro_telephony_recording_policy")
    .select("enabled, retention_days, notice_version").eq("id", true).maybeSingle();
  if (["present_notice", "grant"].includes(action) &&
      (!policy?.enabled || !Number.isInteger(policy.retention_days) || policy.retention_days < 1 ||
       policy.retention_days > 3650 || !policy.notice_version)) {
    return json({ error: "A gravação continua desligada. O administrador ainda não configurou a política e o prazo de retenção." }, 409);
  }
  const { data: existing } = await sb.from("nexuspro_telephony_recording_consents")
    .select("id, assigned_user_id, caller_status, callee_status, notice_version, notice_presented_at, withdrawn_at")
    .eq("call_session_id", callId).maybeSingle();
  if (existing && existing.assigned_user_id !== actor.id) return json({ error: "Só o vendedor responsável pode alterar este consentimento." }, 403);
  if (action === "present_notice") {
    const now = new Date().toISOString();
    if (existing) {
      const { error } = await sb.from("nexuspro_telephony_recording_consents").update({
        notice_version: policy!.notice_version, notice_presented_at: now,
        caller_status: "pending", callee_status: "pending",
        caller_confirmed_at: null, callee_confirmed_at: null,
        caller_method: null, callee_method: null, withdrawn_at: null, updated_at: now,
      }).eq("id", existing.id);
      if (error) return json({ error: "Não foi possível registar a apresentação do aviso." }, 500);
    } else {
      const { error } = await sb.from("nexuspro_telephony_recording_consents").insert({
        call_session_id: callId, assigned_user_id: actor.id,
        caller_status: "pending", callee_status: "pending",
        notice_version: policy!.notice_version, notice_presented_at: now,
      });
      if (error) return json({ error: "Não foi possível registar a apresentação do aviso." }, 500);
    }
    await audit(sb, actor.id, "recording.notice.presented", { call_session_id: callId, notice_version: policy!.notice_version });
    return json({ ok: true, notice_version: policy!.notice_version });
  }
  if (!existing || existing.assigned_user_id !== actor.id || !existing.notice_presented_at) return json({ error: "Apresente primeiro o aviso de gravação." }, 409);
  if (action === "grant" && existing.notice_version !== policy?.notice_version) {
    return json({ error: "O aviso apresentado já não corresponde à política activa. Apresente novamente o aviso." }, 409);
  }
  const participantStatus = participant === "caller" ? existing.caller_status : existing.callee_status;
  const consentClosed = Boolean(existing.withdrawn_at) ||
    ["refused", "withdrawn"].includes(existing.caller_status) ||
    ["refused", "withdrawn"].includes(existing.callee_status);
  if (["grant", "refuse"].includes(action) && consentClosed) {
    return json({ error: "A recusa ou retirada de um participante bloqueia a chamada. Só um novo aviso pode iniciar um novo pedido." }, 409);
  }
  if (["grant", "refuse"].includes(action) && participantStatus !== "pending") {
    return json({ error: "Este participante já respondeu. Para pedir novo consentimento, apresente novamente o aviso." }, 409);
  }
  if (action === "withdraw" && participantStatus !== "granted") {
    return json({ error: "Só é possível retirar um consentimento anteriormente concedido." }, 409);
  }
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (action === "grant") {
    if (body?.confirmed !== true) return json({ error: "Confirme que este participante autorizou expressamente a gravação." }, 400);
    const method = String(body?.method ?? "");
    if (!["verbal", "written"].includes(method)) return json({ error: "Indique como o consentimento foi obtido." }, 400);
    update[participant + "_status"] = "granted";
    update[participant + "_confirmed_at"] = new Date().toISOString();
    update[participant + "_method"] = method;
  } else if (action === "refuse") {
    update[participant + "_status"] = "refused";
    update[participant + "_confirmed_at"] = null;
    update[participant + "_method"] = null;
  } else {
    update[participant + "_status"] = "withdrawn";
    update.withdrawn_at = new Date().toISOString();
  }
  const { error } = await sb.from("nexuspro_telephony_recording_consents").update(update).eq("id", existing.id);
  if (error) return json({ error: "Não foi possível actualizar o consentimento." }, 500);
  if (action !== "grant") await sb.from("nexuspro_telephony_call_summaries").delete().eq("call_session_id", callId);
  await audit(sb, actor.id, "recording.consent." + action, {
    call_session_id: callId, participant, method: action === "grant" ? update[participant + "_method"] : null,
  });
  return json({ ok: true, participant, action });
}));
