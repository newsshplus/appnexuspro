import { loadMeliConfig } from "../_shared/meli-config.ts";
import { adminClient, json } from "../_shared/telephony-private.ts";

const WORKER_SECRET = Deno.env.get("MELI_WORKER_SECRET") || "";
let APP_ID = Deno.env.get("MELI_APP_ID") || "";
let APP_SECRET = Deno.env.get("MELI_APP_SECRET") || "";
let ENCRYPTION_KEY = Deno.env.get("MELI_TOKEN_ENCRYPTION_KEY") || "";
const MAX_BATCH = 25;

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function cryptoKey() {
  const raw = base64ToBytes(ENCRYPTION_KEY);
  if (raw.byteLength !== 32) throw new Error("Chave de cifragem Mercado Livre inválida.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt", "encrypt"]);
}
async function decryptToken(value: string, key: CryptoKey) {
  const [ivPart, cipherPart] = value.split(".");
  if (!ivPart || !cipherPart) throw new Error("Token cifrado inválido.");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(ivPart) },
    key,
    base64ToBytes(cipherPart),
  );
  return new TextDecoder().decode(plain);
}
async function encryptToken(value: string, key: CryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value),
  );
  return bytesToBase64(iv) + "." + bytesToBase64(new Uint8Array(cipher));
}
function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function retryAt(attempt: number) {
  const delayMinutes = Math.min(360, 2 ** Math.min(attempt, 8));
  return new Date(Date.now() + delayMinutes * 60_000).toISOString();
}
async function getValidAccessToken(sb: ReturnType<typeof adminClient>, account: any, key: CryptoKey) {
  let accessToken = await decryptToken(account.access_token_ciphertext, key);
  const expiresAt = new Date(account.token_expires_at).getTime();
  if (Number.isFinite(expiresAt) && expiresAt > Date.now() + 5 * 60_000) return accessToken;
  if (!APP_ID || !APP_SECRET) throw new Error("Credenciais da aplicação Mercado Livre não configuradas.");
  const refreshToken = await decryptToken(account.refresh_token_ciphertext, key);
  const response = await fetch("https://api.mercadolibre.com/oauth/token", {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: APP_ID,
      client_secret: APP_SECRET,
      refresh_token: refreshToken,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.access_token || !body?.refresh_token) {
    if (response.status === 400 || response.status === 401) {
      await sb.from("meli_seller_accounts").update({ status: "reauthorization_required", updated_at: new Date().toISOString() }).eq("id", account.id);
    }
    throw new Error("Não foi possível renovar a autorização da conta Mercado Livre.");
  }
  const now = new Date().toISOString();
  const { error } = await sb.from("meli_seller_accounts").update({
    access_token_ciphertext: await encryptToken(body.access_token, key),
    refresh_token_ciphertext: await encryptToken(body.refresh_token, key),
    token_expires_at: new Date(Date.now() + Number(body.expires_in || 21600) * 1000).toISOString(),
    status: "connected",
    last_validated_at: now,
    updated_at: now,
  }).eq("id", account.id);
  if (error) throw new Error("Falha ao guardar a renovação segura da conta Mercado Livre.");
  accessToken = body.access_token;
  return accessToken;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!WORKER_SECRET || !safeEqual(req.headers.get("x-meli-worker-secret") || "", WORKER_SECRET)) {
    return json({ error: "Não autorizado." }, 401);
  }
  const sb = adminClient();
  const cfg = await loadMeliConfig(sb);
  APP_ID = cfg.appId; APP_SECRET = cfg.appSecret; ENCRYPTION_KEY = cfg.tokenKey;
  if (!APP_ID || !APP_SECRET || !ENCRYPTION_KEY) {
    return json({ error: "Configuração do processador Mercado Livre incompleta." }, 503);
  }

  const key = await cryptoKey();
  const body = await req.json().catch(() => ({}));
  const requestedLimit = Number(body?.limit || 20);
  const limit = Number.isFinite(requestedLimit) ? Math.min(MAX_BATCH, Math.max(1, Math.floor(requestedLimit))) : 20;
  const { data: events, error: claimError } = await sb.rpc("claim_meli_webhook_events", { p_limit: limit });
  if (claimError) {
    console.error("[mercadolivre-processor] queue claim failed:", claimError.message);
    return json({ error: "Não foi possível obter notificações pendentes." }, 500);
  }

  let processed = 0;
  let retried = 0;
  let reauthorization = 0;
  for (const event of events || []) {
    try {
      const { data: account, error: accountError } = await sb.from("meli_seller_accounts")
        .select("id,marketplace_user_id,access_token_ciphertext,refresh_token_ciphertext,token_expires_at,status")
        .eq("marketplace_user_id", String(event.marketplace_user_id || ""))
        .maybeSingle();
      if (accountError) throw new Error("Falha ao localizar a conta Mercado Livre.");
      if (!account || account.status !== "connected") throw new Error("Conta Mercado Livre ainda não está conectada ou exige nova autorização.");

      const resource = String(event.resource || "");
      if (!/^\/[a-zA-Z0-9_/-]+$/.test(resource) || resource.includes("..")) throw new Error("Resource da notificação inválido.");
      const token = await getValidAccessToken(sb, account, key);
      const response = await fetch("https://api.mercadolibre.com" + resource, {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error("API Mercado Livre respondeu com estado " + response.status + ".");
      const resourceData = await response.json();
      const { error: saveError } = await sb.from("meli_resource_snapshots").upsert({
        marketplace_user_id: account.marketplace_user_id,
        topic: event.topic,
        resource,
        response: resourceData,
        fetched_at: new Date().toISOString(),
      }, { onConflict: "marketplace_user_id,topic,resource" });
      if (saveError) throw new Error("Falha ao guardar o espelho isolado do Mercado Livre.");
      const { error: doneError } = await sb.from("meli_webhook_events").update({
        processed_at: new Date().toISOString(),
        processing_error: null,
        processing_started_at: null,
        next_attempt_at: null,
      }).eq("id", event.id);
      if (doneError) throw new Error("Falha ao concluir a notificação.");
      processed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro desconhecido no processamento.";
      const needsAuth = message.includes("exige nova autorização") || message.includes("renovar a autorização");
      if (needsAuth) reauthorization++;
      const { error: updateError } = await sb.from("meli_webhook_events").update({
        processing_error: message.slice(0, 500),
        processing_started_at: null,
        next_attempt_at: Number(event.attempts || 0) >= 8 ? null : retryAt(Number(event.attempts || 1)),
      }).eq("id", event.id);
      if (updateError) console.error("[mercadolivre-processor] failed to persist retry state:", updateError.message);
      else retried++;
      console.error("[mercadolivre-processor] event failed:", event.id, message);
    }
  }

  return json({ success: true, claimed: (events || []).length, processed, retried, reauthorization_required: reauthorization });
});
