import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, json } from "../_shared/telephony-private.ts";

const EXPECTED_APP_ID = Deno.env.get("MELI_APP_ID") || "";
const MAX_BODY_BYTES = 64 * 1024;

async function stableId(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const length = Number(req.headers.get("content-length") || "0");
  if (length > MAX_BODY_BYTES) return json({ error: "Notificação demasiado grande." }, 413);

  let raw = "";
  try {
    raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "Notificação demasiado grande." }, 413);
  } catch {
    return json({ error: "Corpo inválido." }, 400);
  }
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: "JSON inválido." }, 400);
  }

  const topic = String(event.topic || "").trim();
  const resource = String(event.resource || "").trim();
  const userId = String(event.user_id || "").trim();
  const applicationId = String(event.application_id || "").trim();
  if (!topic || !resource || !userId || !applicationId) return json({ error: "Campos obrigatórios em falta." }, 400);
  if (!/^\/[a-zA-Z0-9_/-]+$/.test(resource) || resource.includes("..")) return json({ error: "Resource inválido." }, 400);
  if (EXPECTED_APP_ID && applicationId !== EXPECTED_APP_ID) return json({ error: "Aplicação não reconhecida." }, 401);

  const notificationId = String(event._id || await stableId([topic, resource, userId, String(event.sent || "")].join("|")));
  const sb = adminClient();
  const { error } = await sb.from("meli_webhook_events").upsert({
    notification_id: notificationId,
    marketplace_user_id: userId,
    topic,
    resource,
    payload: event,
  }, { onConflict: "notification_id", ignoreDuplicates: true });

  if (error) {
    console.error("[mercadolivre-webhook] persistence failed:", error.message);
    // A non-200 response asks Mercado Livre to retry delivery.
    return json({ error: "Não foi possível guardar a notificação." }, 503);
  }
  return json({ received: true }, 200);
});
