import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { adminClient, audit, json, MAX_RECORDING_BYTES, MIME_EXTENSIONS, RECORDING_BUCKET, safeEqual, sha256, readLimitedBody } from "../_shared/telephony-private.ts";

serve(withAuth("public", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const expectedSecret = Deno.env.get("TELEPHONY_RECORDING_WEBHOOK_SECRET") || "";
  const suppliedSecret = req.headers.get("x-telephony-recording-secret") || "";
  if (!expectedSecret) return json({ error: "Ingestão de gravações ainda não foi configurada." }, 503);
  if (!safeEqual(expectedSecret, suppliedSecret)) return json({ error: "Não autorizado." }, 401);
  const callId = req.headers.get("x-call-session-id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return json({ error: "Identificador de chamada inválido." }, 400);
  const contentType = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const extension = MIME_EXTENSIONS[contentType];
  if (!extension) return json({ error: "Formato de áudio não permitido." }, 415);
  const declaredSize = Number(req.headers.get("content-length") || 0);
  if (declaredSize > MAX_RECORDING_BYTES) return json({ error: "Gravação excede o limite de 100 MB." }, 413);
  const sb = adminClient();
  const { data: call } = await sb.from("nexuspro_telephony_call_sessions")
    .select("id, assigned_user_id, status, ended_at").eq("id", callId).maybeSingle();
  if (!call) return json({ error: "Chamada não encontrada." }, 404);
  if (call.status !== "completed" || !call.ended_at) return json({ error: "A gravação só pode ser recebida depois de a chamada terminar." }, 409);
  const { data: consent } = await sb.from("nexuspro_telephony_recording_consents")
    .select("assigned_user_id, caller_status, callee_status, notice_version, notice_presented_at, caller_confirmed_at, callee_confirmed_at, caller_method, callee_method, withdrawn_at")
    .eq("call_session_id", callId).maybeSingle();
  const { data: policy } = await sb.from("nexuspro_telephony_recording_policy")
    .select("enabled, retention_days, notice_version").eq("id", true).maybeSingle();
  if (!consent || consent.assigned_user_id !== call.assigned_user_id ||
      consent.caller_status !== "granted" || consent.callee_status !== "granted" ||
      !consent.notice_presented_at || consent.withdrawn_at ||
      !consent.caller_confirmed_at || !consent.callee_confirmed_at ||
      !consent.caller_method || !consent.callee_method ||
      new Date(consent.caller_confirmed_at).getTime() > new Date(call.ended_at).getTime() ||
      new Date(consent.callee_confirmed_at).getTime() > new Date(call.ended_at).getTime()) {
    return json({ error: "A gravação exige consentimento explícito dos dois participantes antes do fim da chamada." }, 403);
  }
  if (!policy?.enabled || !Number.isInteger(policy.retention_days) || policy.retention_days < 1 ||
      policy.retention_days > 3650 || consent.notice_version !== policy.notice_version) {
    return json({ error: "A política de gravação está desligada ou a versão do aviso já mudou." }, 409);
  }
  const bytes = await readLimitedBody(req, MAX_RECORDING_BYTES).catch(() => null);
  if (!bytes) return json({ error: "Ficheiro vazio ou superior a 100 MB." }, 413);
  if (!bytes.length || (declaredSize > 0 && bytes.byteLength !== declaredSize)) return json({ error: "Tamanho do áudio inválido." }, 413);
  const { data: existing } = await sb.from("nexuspro_telephony_recordings").select("id").eq("call_session_id", callId).maybeSingle();
  if (existing) return json({ error: "Esta chamada já possui uma gravação registada." }, 409);
  const objectPath = call.assigned_user_id + "/" + callId + "/" + crypto.randomUUID() + "." + extension;
  const durationHeader = Number(req.headers.get("x-recording-duration-seconds") || "");
  const durationSeconds = Number.isInteger(durationHeader) && durationHeader >= 0 && durationHeader <= 86400 ? durationHeader : null;
  const uploadedAt = new Date().toISOString();
  const retentionUntil = new Date(Date.now() + policy.retention_days * 86400000).toISOString();
  const upload = await sb.storage.from(RECORDING_BUCKET).upload(objectPath, bytes, { contentType, upsert: false });
  if (upload.error) return json({ error: "Não foi possível guardar o áudio no bucket privado." }, 500);
  const { data: recording, error: insertError } = await sb.from("nexuspro_telephony_recordings").insert({
    call_session_id: callId, assigned_user_id: call.assigned_user_id,
    bucket_id: RECORDING_BUCKET, object_path: objectPath,
    content_type: contentType, file_size_bytes: bytes.byteLength, duration_seconds: durationSeconds,
    sha256: await sha256(bytes), status: "quarantined", retention_until: retentionUntil, uploaded_at: uploadedAt,
  }).select("id").single();
  if (insertError || !recording) {
    await sb.storage.from(RECORDING_BUCKET).remove([objectPath]);
    return json({ error: "Não foi possível registar os metadados da gravação." }, 500);
  }
  const { error: activateError } = await sb.from("nexuspro_telephony_recordings")
    .update({ status: "available" }).eq("id", recording.id).eq("status", "quarantined");
  if (activateError) {
    await sb.storage.from(RECORDING_BUCKET).remove([objectPath]);
    await sb.from("nexuspro_telephony_recordings").update({ status: "failed", deleted_at: new Date().toISOString() }).eq("id", recording.id);
    return json({ error: "A gravação ficou em quarentena porque a validação de privacidade falhou." }, 409);
  }
  await audit(sb, null, "recording.available", { call_session_id: callId, recording_id: recording.id, size_bytes: bytes.byteLength, retention_until: retentionUntil });
  return json({ ok: true, recording_id: recording.id, retention_until: retentionUntil });
}));
