import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { actorFromRequest, adminClient, audit, isAdmin, json, RECORDING_BUCKET, SIGNED_URL_SECONDS } from "../_shared/telephony-private.ts";

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const sb = adminClient();
  const actor = await actorFromRequest(req, sb);
  if (!actor) return json({ error: "Sessão de utilizador inválida." }, 401);
  const body = await req.json().catch(() => null);
  const action = String(body?.action ?? "signed_url");
  const recordingId = String(body?.recording_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(recordingId)) return json({ error: "Gravação inválida." }, 400);
  const { data: recording } = await sb.from("nexuspro_telephony_recordings")
    .select("id, call_session_id, assigned_user_id, bucket_id, object_path, status, retention_until")
    .eq("id", recordingId).maybeSingle();
  if (!recording) return json({ error: "Gravação não encontrada." }, 404);
  if (recording.bucket_id !== RECORDING_BUCKET) return json({ error: "Bucket não autorizado." }, 403);

  if (action === "grant") {
    if (!(await isAdmin(sb, actor.id))) return json({ error: "Apenas administradores podem conceder acesso excepcional." }, 403);
    if (recording.status !== "available" || !recording.retention_until || new Date(recording.retention_until).getTime() <= Date.now()) {
      return json({ error: "Só é possível conceder acesso a uma gravação disponível e dentro da retenção." }, 410);
    }
    const granteeId = String(body?.grantee_user_id ?? "");
    const reason = String(body?.reason ?? "").trim();
    const minutes = Number(body?.expires_in_minutes ?? 15);
    if (!/^[0-9a-f-]{36}$/i.test(granteeId) || reason.length < 15 || reason.length > 500) {
      return json({ error: "Indique uma conta de destino válida e um motivo com pelo menos 15 caracteres." }, 400);
    }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 60) return json({ error: "A concessão deve expirar entre 5 e 60 minutos." }, 400);
    const { data: targetUser, error: targetError } = await sb.auth.admin.getUserById(granteeId);
    if (targetError || !targetUser?.user) return json({ error: "A conta de destino não existe ou está indisponível." }, 400);
    const expiresAt = new Date(Date.now() + minutes * 60000).toISOString();
    const { data: grant, error } = await sb.from("nexuspro_telephony_recording_access_grants").insert({
      recording_id: recordingId, grantee_user_id: granteeId, granted_by_user_id: actor.id, reason, expires_at: expiresAt,
    }).select("id").single();
    if (error || !grant) return json({ error: "Não foi possível registar a concessão." }, 500);
    await audit(sb, actor.id, "recording.access.granted", { recording_id: recordingId, grantee_user_id: granteeId, reason, expires_at: expiresAt });
    return json({ ok: true, grant_id: grant.id, expires_at: expiresAt });
  }

  if (action === "revoke") {
    const admin = await isAdmin(sb, actor.id);
    if (recording.assigned_user_id !== actor.id && !admin) return json({ error: "Sem permissão para revogar esta concessão." }, 403);
    const grantId = String(body?.grant_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(grantId)) return json({ error: "Concessão inválida." }, 400);
    const { error } = await sb.from("nexuspro_telephony_recording_access_grants")
      .update({ revoked_at: new Date().toISOString() }).eq("id", grantId).eq("recording_id", recordingId).is("revoked_at", null);
    if (error) return json({ error: "Não foi possível revogar o acesso." }, 500);
    await audit(sb, actor.id, "recording.access.revoked", { recording_id: recordingId, grant_id: grantId });
    return json({ ok: true });
  }

  if (action !== "signed_url") return json({ error: "Acção inválida." }, 400);
  if (recording.status !== "available" || !recording.retention_until || new Date(recording.retention_until).getTime() <= Date.now()) {
    return json({ error: "A gravação expirou ou foi eliminada." }, 410);
  }
  let allowed = recording.assigned_user_id === actor.id || (await isAdmin(sb, actor.id));
  if (!allowed) {
    const { data: grant } = await sb.from("nexuspro_telephony_recording_access_grants")
      .select("id").eq("recording_id", recordingId).eq("grantee_user_id", actor.id)
      .is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
    allowed = Boolean(grant);
  }
  if (!allowed) return json({ error: "Esta gravação é privada. Não existe concessão válida para a sua conta." }, 403);
  const { data: signed, error } = await sb.storage.from(RECORDING_BUCKET).createSignedUrl(recording.object_path, SIGNED_URL_SECONDS);
  if (error || !signed?.signedUrl) return json({ error: "Não foi possível emitir o acesso temporário." }, 500);
  await audit(sb, actor.id, "recording.accessed", { recording_id: recordingId, call_session_id: recording.call_session_id, signed_url_ttl_seconds: SIGNED_URL_SECONDS });
  return json({ ok: true, signed_url: signed.signedUrl, expires_in: SIGNED_URL_SECONDS });
}));
