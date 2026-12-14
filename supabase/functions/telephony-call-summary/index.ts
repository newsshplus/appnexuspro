import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { actorFromRequest, adminClient, audit, json } from "../_shared/telephony-private.ts";
import { resolveAiRoute } from "../_shared/ai-route.ts";

const FALLBACK_MODEL = "openai/gpt-oss-120b";

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const sb = adminClient();
  const actor = await actorFromRequest(req, sb);
  if (!actor) return json({ error: "Sessão de utilizador inválida." }, 401);
  const body = await req.json().catch(() => null);
  const callId = String(body?.call_session_id ?? "");
  const transcript = String(body?.transcript ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return json({ error: "Chamada inválida." }, 400);
  if (transcript.length < 40 || transcript.length > 40000) return json({ error: "A transcrição deve ter entre 40 e 40.000 caracteres." }, 400);
  const { data: call } = await sb.from("nexuspro_telephony_call_sessions")
    .select("id, assigned_user_id, status, direction, duration_seconds, ended_at").eq("id", callId).maybeSingle();
  if (!call) return json({ error: "Chamada não encontrada." }, 404);
  if (call.assigned_user_id !== actor.id) return json({ error: "O resumo só pode ser criado pelo vendedor responsável." }, 403);
  if (call.status !== "completed" || !call.ended_at) return json({ error: "O resumo só pode ser criado depois de a chamada terminar." }, 409);
  const { data: consent } = await sb.from("nexuspro_telephony_recording_consents")
    .select("assigned_user_id, caller_status, callee_status, notice_version, withdrawn_at, caller_confirmed_at, callee_confirmed_at, caller_method, callee_method")
    .eq("call_session_id", callId).maybeSingle();
  const { data: policy } = await sb.from("nexuspro_telephony_recording_policy")
    .select("enabled, notice_version").eq("id", true).maybeSingle();
  if (!consent || consent.assigned_user_id !== actor.id || consent.caller_status !== "granted" || consent.callee_status !== "granted" ||
      consent.withdrawn_at || !consent.caller_confirmed_at || !consent.callee_confirmed_at ||
      !consent.caller_method || !consent.callee_method ||
      new Date(consent.caller_confirmed_at).getTime() > new Date(call.ended_at).getTime() ||
      new Date(consent.callee_confirmed_at).getTime() > new Date(call.ended_at).getTime() ||
      !policy?.enabled || consent.notice_version !== policy.notice_version) {
    return json({ error: "O resumo está bloqueado: falta consentimento bilateral ou a política já não está activa." }, 403);
  }
  const route = await resolveAiRoute(sb, "complex", FALLBACK_MODEL);
  if (!route.apiKey) return json({ error: "Não existe fornecedor de IA configurado para gerar o resumo." }, 503);
  const prompt = "Produza um resumo privado e fiel de uma chamada comercial. Não invente factos, preços, promessas ou compromissos.\n" +
    "Devolva exclusivamente JSON válido com as chaves summary, key_points e follow_up_items.\n" +
    "Identifique dúvidas, necessidades, objecções, decisões e próximos passos. Omita números de telefone completos, dados de pagamento e outros dados pessoais desnecessários.\n" +
    "Chamada: " + call.direction + "; duração: " + String(call.duration_seconds ?? "não registada") + " segundos.\nTranscrição:\n" + transcript;
  const response = await fetch(route.apiUrl, {
    method: "POST",
    headers: { Authorization: "Bearer " + route.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: route.model,
      messages: [
        { role: "system", content: "És um assistente de apoio ao vendedor. Trabalha apenas com o conteúdo fornecido. Responde em português claro." },
        { role: "user", content: prompt },
      ],
      temperature: 0.2, max_tokens: Math.min(Number(route.maxTokens) || 1800, 1800), stream: false,
    }),
    signal: AbortSignal.timeout(45000),
  }).catch(() => null);
  if (!response?.ok) {
    const status = response?.status ?? 0;
    await audit(sb, actor.id, "call.summary.failed", { call_session_id: callId, provider: route.provider, status });
    return json({ error: status === 429 ? "Limite do fornecedor de IA atingido. Tente novamente." : "Não foi possível gerar o resumo da chamada." }, status === 429 ? 429 : 502);
  }
  const payload = await response.json().catch(() => null);
  const raw = String(payload?.choices?.[0]?.message?.content ?? "").trim();
  let parsed: { summary?: string; key_points?: unknown[]; follow_up_items?: unknown[] } = {};
  try {
    const first = raw.indexOf("{"), last = raw.lastIndexOf("}");
    parsed = JSON.parse(first >= 0 && last > first ? raw.slice(first, last + 1) : raw);
  } catch { parsed = { summary: raw, key_points: [], follow_up_items: [] }; }
  const summaryText = String(parsed.summary ?? raw).trim().slice(0, 12000);
  if (!summaryText) return json({ error: "O fornecedor devolveu um resumo vazio." }, 502);
  const keyPoints = Array.isArray(parsed.key_points) ? parsed.key_points.slice(0, 6).map((v) => String(v).slice(0, 500)) : [];
  const followUps = Array.isArray(parsed.follow_up_items) ? parsed.follow_up_items.slice(0, 5).map((v) => String(v).slice(0, 500)) : [];
  const { data: latestConsent } = await sb.from("nexuspro_telephony_recording_consents")
    .select("assigned_user_id, caller_status, callee_status, notice_version, withdrawn_at, caller_confirmed_at, callee_confirmed_at, caller_method, callee_method")
    .eq("call_session_id", callId).maybeSingle();
  const { data: latestPolicy } = await sb.from("nexuspro_telephony_recording_policy")
    .select("enabled, notice_version").eq("id", true).maybeSingle();
  if (!latestConsent || latestConsent.assigned_user_id !== actor.id ||
      latestConsent.caller_status !== "granted" || latestConsent.callee_status !== "granted" ||
      latestConsent.withdrawn_at || !latestConsent.caller_method || !latestConsent.callee_method ||
      !latestConsent.caller_confirmed_at || !latestConsent.callee_confirmed_at ||
      new Date(latestConsent.caller_confirmed_at).getTime() > new Date(call.ended_at).getTime() ||
      new Date(latestConsent.callee_confirmed_at).getTime() > new Date(call.ended_at).getTime() ||
      !latestPolicy?.enabled || latestConsent.notice_version !== latestPolicy.notice_version) {
    return json({ error: "O consentimento foi alterado durante a geração. O resumo não foi guardado." }, 409);
  }
  const { data: recording } = await sb.from("nexuspro_telephony_recordings")
    .select("id").eq("call_session_id", callId).eq("status", "available").maybeSingle();
  const { data: saved, error } = await sb.from("nexuspro_telephony_call_summaries").upsert({
    call_session_id: callId, assigned_user_id: actor.id, recording_id: recording?.id ?? null,
    summary_text: summaryText, key_points: keyPoints, follow_up_items: followUps,
    model_name: route.model, redacted: false, status: "draft", generated_at: new Date().toISOString(),
  }, { onConflict: "call_session_id" }).select("id, summary_text, key_points, follow_up_items, generated_at").single();
  if (error || !saved) return json({ error: "Não foi possível guardar o resumo privado." }, 500);
  await audit(sb, actor.id, "call.summary.generated", { call_session_id: callId, provider: route.provider, model: route.model });
  return json({ ok: true, summary: saved });
}));
