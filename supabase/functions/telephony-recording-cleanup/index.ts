import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { actorFromRequest, adminClient, audit, isAdmin, json, RECORDING_BUCKET } from "../_shared/telephony-private.ts";

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const sb = adminClient();
  const actor = await actorFromRequest(req, sb);
  if (!actor || !(await isAdmin(sb, actor.id))) return json({ error: "Apenas administradores podem executar a limpeza." }, 403);
  const now = new Date().toISOString();
  const quarantineBefore = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [pending, expired, abandoned, failed] = await Promise.all([
    sb.from("nexuspro_telephony_recordings").select("id, call_session_id, assigned_user_id, bucket_id, object_path").eq("status", "deletion_pending").limit(200),
    sb.from("nexuspro_telephony_recordings").select("id, call_session_id, assigned_user_id, bucket_id, object_path").eq("status", "available").lte("retention_until", now).limit(200),
    sb.from("nexuspro_telephony_recordings").select("id, call_session_id, assigned_user_id, bucket_id, object_path").eq("status", "quarantined").lt("uploaded_at", quarantineBefore).limit(200),
    sb.from("nexuspro_telephony_recordings").select("id, call_session_id, assigned_user_id, bucket_id, object_path").eq("status", "failed").lt("uploaded_at", quarantineBefore).limit(200),
  ]);
  if (pending.error || expired.error || abandoned.error || failed.error) return json({ error: "Não foi possível consultar gravações para limpeza." }, 500);
  const items = [...(pending.data ?? []), ...(expired.data ?? []), ...(abandoned.data ?? []), ...(failed.data ?? [])];
  let removed = 0;
  for (const item of items) {
    const { error: storageError } = await sb.storage.from(item.bucket_id || RECORDING_BUCKET).remove([item.object_path]);
    if (storageError) { console.error("[telephony-recording-cleanup] storage removal failed:", storageError.message); continue; }
    const { error: updateError } = await sb.from("nexuspro_telephony_recordings")
      .update({ status: "deleted", deleted_at: now }).eq("id", item.id).neq("status", "deleted");
    if (updateError) continue;
    await audit(sb, actor.id, "recording.deleted", { recording_id: item.id, call_session_id: item.call_session_id, assigned_user_id: item.assigned_user_id });
    removed++;
  }
  const hasMore = (pending.data ?? []).length === 200 || (expired.data ?? []).length === 200 ||
    (abandoned.data ?? []).length === 200 || (failed.data ?? []).length === 200;
  return json({ ok: true, removed, processed: items.length, has_more: hasMore });
}));
