import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { actorFromRequest, adminClient, audit, json, isAdmin, MAX_RECORDING_BYTES, MIME_EXTENSIONS, RECORDING_BUCKET, sha256 } from "../_shared/telephony-private.ts";
import { buildCandidates, chatWithFailover } from "../_shared/ai-providers.ts";

// Encerra a chamada, guarda a gravação (bucket privado), transcreve (Groq Whisper) e analisa o tom do cliente e do vendedor.
serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const sb = adminClient();
  const actor = await actorFromRequest(req, sb);
  if (!actor) return json({ error: "Sessão inválida." }, 401);
  const form = await req.formData().catch(() => null);
  if (!form) return json({ error: "Pedido inválido." }, 400);
  const callId = String(form.get("call_id") || "");
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return json({ error: "Chamada inválida." }, 400);
  const file = form.get("audio");

  const { data: call } = await sb.from("nexuspro_telephony_call_sessions")
    .select("id,assigned_user_id,direction,status,started_at,answered_at,ended_at,duration_seconds").eq("id", callId).maybeSingle();
  if (!call) return json({ error: "Chamada não encontrada." }, 404);
  if (call.assigned_user_id !== actor.id && !(await isAdmin(sb, actor.id))) return json({ error: "Sem permissão." }, 403);

  const endedAt = call.ended_at ? new Date(call.ended_at) : new Date();
  const base = new Date(call.answered_at || call.started_at).getTime();
  const duration = call.duration_seconds ?? Math.max(0, Math.round((endedAt.getTime() - base) / 1000));
  await sb.from("nexuspro_telephony_call_sessions").update({ status: "completed", ended_at: endedAt.toISOString(), duration_seconds: duration }).eq("id", callId);

  if (!(file instanceof File) || file.size < 2000) return json({ ok: true, recorded: false, reason: "sem áudio gravado" });
  if (file.size > MAX_RECORDING_BYTES) return json({ error: "Gravação excede 100 MB." }, 413);
  const contentType = (file.type || "audio/webm").split(";")[0].trim().toLowerCase();
  const ext = MIME_EXTENSIONS[contentType];
  if (!ext) return json({ error: "Formato de áudio não permitido." }, 415);

  const { data: policy } = await sb.from("nexuspro_telephony_recording_policy").select("enabled,retention_days,notice_version").eq("id", true).maybeSingle();
  if (!policy?.enabled || !policy.retention_days || !policy.notice_version) {
    return json({ error: "A política de gravação está desligada. Execute o SQL de activação (docs/telefonia/ATIVAR_GRAVACAO.sql)." }, 409);
  }

  // Consentimento: aviso prévio da empresa aos dois participantes (declaração registada em auditoria).
  const confirmed = new Date(call.started_at).toISOString();
  const { error: consentErr } = await sb.from("nexuspro_telephony_recording_consents").upsert({
    call_session_id: callId, assigned_user_id: call.assigned_user_id,
    caller_status: "granted", callee_status: "granted", notice_version: policy.notice_version,
    notice_presented_at: confirmed, caller_confirmed_at: confirmed, callee_confirmed_at: confirmed,
    caller_method: "aviso_previo_empresa", callee_method: "aviso_previo_empresa", updated_at: new Date().toISOString(),
  }, { onConflict: "call_session_id" });
  if (consentErr) return json({ error: "Registo de consentimento falhou: " + consentErr.message }, 500);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const { data: existing } = await sb.from("nexuspro_telephony_recordings").select("id").eq("call_session_id", callId).maybeSingle();
  if (existing) return json({ ok: true, recorded: true, duplicate: true });
  const objectPath = `${call.assigned_user_id}/${callId}/${crypto.randomUUID()}.${ext}`;
  const up = await sb.storage.from(RECORDING_BUCKET).upload(objectPath, bytes, { contentType, upsert: false });
  if (up.error) return json({ error: "Não foi possível guardar o áudio: " + up.error.message }, 500);
  const retentionUntil = new Date(Date.now() + policy.retention_days * 86400000).toISOString();
  const { data: rec, error: recErr } = await sb.from("nexuspro_telephony_recordings").insert({
    call_session_id: callId, assigned_user_id: call.assigned_user_id, bucket_id: RECORDING_BUCKET, object_path: objectPath,
    content_type: contentType, file_size_bytes: bytes.byteLength, duration_seconds: duration, sha256: await sha256(bytes),
    status: "available", retention_until: retentionUntil,
  }).select("id").single();
  if (recErr || !rec) { await sb.storage.from(RECORDING_BUCKET).remove([objectPath]); return json({ error: "Não foi possível registar a gravação: " + (recErr?.message || "") }, 500); }
  await audit(sb, actor.id, "recording.available", { call_session_id: callId, recording_id: rec.id, consent: "aviso_previo_empresa" });

  // Transcrição + análise (falhas aqui não perdem a gravação)
  let analysisOk = false; let reason = "";
  try {
    const cands = await buildCandidates(sb);
    const groq = cands.find((c) => c.provider === "groq");
    if (!groq) throw new Error("Sem chave Groq para transcrever (Admin > Integrações).");
    const fd = new FormData();
    fd.append("file", new File([bytes], "chamada." + ext, { type: contentType }));
    fd.append("model", "whisper-large-v3-turbo"); fd.append("language", "pt"); fd.append("response_format", "json");
    const tr = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + groq.key }, body: fd, signal: AbortSignal.timeout(110000) });
    if (!tr.ok) throw new Error("Transcrição falhou (" + tr.status + ").");
    const transcript = String((await tr.json())?.text || "").trim();
    if (transcript.length < 20) throw new Error("Áudio sem fala suficiente para analisar.");
    const prompt = "Analise esta chamada comercial (" + (call.direction === "inbound" ? "recebida" : "efectuada") + ", " + duration + " s). A transcrição junta as duas vozes, sem identificar quem fala: deduza pelo contexto (vendedor vs cliente). Não invente factos.\n" +
      "Devolva APENAS JSON com: summary (string), key_points (array até 6), follow_up_items (array até 5), client_tone (\"cordial\"|\"neutro\"|\"impaciente\"|\"hostil\"), client_hostile (boolean), seller_tone (\"cordial\"|\"neutro\"|\"seco\"|\"hostil\"), seller_courteous (boolean), seller_score (0-10 qualidade do atendimento), client_interest (\"alto\"|\"medio\"|\"baixo\"), outcome (\"venda\"|\"orcamento\"|\"duvida\"|\"reclamacao\"|\"sem_interesse\"|\"outro\"), objections (array), issues (array de falhas do vendedor, se houver).\n\nTranscrição:\n" + transcript.slice(0, 30000);
    const res = await chatWithFailover(cands.filter((c) => c.provider !== "x"), { messages: [{ role: "system", content: "És um auditor de qualidade de atendimento comercial. Responde em português, só JSON." }, { role: "user", content: prompt }], temperature: 0.2, max_tokens: 1500 }, 60000);
    if (!res.ok) throw new Error("Análise por IA indisponível.");
    const raw = String(res.data?.choices?.[0]?.message?.content || "");
    const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
    const parsed = JSON.parse(a >= 0 && b > a ? raw.slice(a, b + 1) : raw);
    await sb.from("nexuspro_telephony_call_summaries").upsert({
      call_session_id: callId, assigned_user_id: call.assigned_user_id, recording_id: rec.id,
      summary_text: String(parsed.summary || "Sem resumo.").slice(0, 12000),
      key_points: (Array.isArray(parsed.key_points) ? parsed.key_points : []).slice(0, 6).map((v: unknown) => String(v).slice(0, 500)),
      follow_up_items: (Array.isArray(parsed.follow_up_items) ? parsed.follow_up_items : []).slice(0, 5).map((v: unknown) => String(v).slice(0, 500)),
      analysis: { client_tone: parsed.client_tone, client_hostile: !!parsed.client_hostile, seller_tone: parsed.seller_tone, seller_courteous: parsed.seller_courteous !== false, seller_score: Number(parsed.seller_score) || null, client_interest: parsed.client_interest, outcome: parsed.outcome, objections: parsed.objections || [], issues: parsed.issues || [] },
      transcript_text: transcript.slice(0, 60000), model_name: res.used?.model || null, status: "draft", generated_at: new Date().toISOString(),
    }, { onConflict: "call_session_id" });
    analysisOk = true;
  } catch (e) { reason = e instanceof Error ? e.message : "Falha na análise."; console.error("[telephony-call-finalize]", reason); }
  return json({ ok: true, recorded: true, analyzed: analysisOk, reason });
}));
