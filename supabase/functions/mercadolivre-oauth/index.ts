import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { withAuth } from "../_shared/guard.ts";
import { loadMeliConfig, meliConfigured, type MeliConfig } from "../_shared/meli-config.ts";
import { actorFromRequest, adminClient, isAdmin, json } from "../_shared/telephony-private.ts";


function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
async function encryptToken(value: string, tokenKey: string) {
  const rawKey = base64ToBytes(tokenKey);
  if (rawKey.byteLength !== 32) throw new Error("MELI_TOKEN_ENCRYPTION_KEY deve conter 32 bytes em Base64.");
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return bytesToBase64(iv) + "." + bytesToBase64(new Uint8Array(cipher));
}
async function hashState(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function html(message: string, status = 200) {
  return new Response("<!doctype html><html lang=\"pt\"><meta charset=\"utf-8\"><title>Mercado Livre</title><body style=\"font:16px sans-serif;padding:32px\"><h2>" + message + "</h2><p>Pode fechar esta janela e voltar ao NexusPro.</p></body></html>", {
    status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

serve(withAuth("public", async (req) => {
  const sb = adminClient();
  const cfg: MeliConfig = await loadMeliConfig(sb);
  const configured = () => meliConfigured(cfg);
  const APP_ID = cfg.appId, APP_SECRET = cfg.appSecret, REDIRECT_URI = cfg.redirectUri;
  const url = new URL(req.url);
  if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) {
    if (url.searchParams.has("error")) return html("A autorização do Mercado Livre foi cancelada.", 400);
    if (!configured()) return html("A integração ainda não está configurada no servidor.", 503);
    const code = url.searchParams.get("code") || "";
    const state = url.searchParams.get("state") || "";
    if (!code || !state || state.length > 256) return html("Retorno OAuth inválido.", 400);
    const stateHash = await hashState(state);
    const { data: pending, error: stateError } = await sb.from("meli_oauth_states")
      .update({ consumed_at: new Date().toISOString() })
      .eq("state_hash", stateHash).is("consumed_at", null).gt("expires_at", new Date().toISOString())
      .select("initiated_by").maybeSingle();
    if (stateError || !pending) return html("O pedido de autorização expirou ou já foi utilizado. Inicie novamente no NexusPro.", 400);

    const tokenResponse = await fetch("https://api.mercadolibre.com/oauth/token", {
      method: "POST",
      headers: { "Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", client_id: APP_ID, client_secret: APP_SECRET, code, redirect_uri: REDIRECT_URI }),
      signal: AbortSignal.timeout(20000),
    });
    const token = await tokenResponse.json().catch(() => null);
    if (!tokenResponse.ok || !token?.access_token || !token?.refresh_token || !token?.user_id) {
      console.error("[mercadolivre-oauth] token exchange failed", tokenResponse.status, token?.error || "invalid response");
      return html("Não foi possível concluir a autorização. Verifique a aplicação e o Redirect URI no Mercado Livre Developers.", 502);
    }
    const profileResponse = await fetch("https://api.mercadolibre.com/users/me", {
      headers: { Authorization: "Bearer " + token.access_token },
      signal: AbortSignal.timeout(15000),
    });
    const profile = await profileResponse.json().catch(() => null);
    if (!profileResponse.ok || String(profile?.id) !== String(token.user_id)) return html("Não foi possível validar a conta autorizada.", 502);

    const { error: saveError } = await sb.from("meli_seller_accounts").upsert({
      marketplace_user_id: String(token.user_id), nickname: profile.nickname || null,
      country_id: profile.country_id || null, scopes: String(token.scope || "").split(" ").filter(Boolean),
      access_token_ciphertext: await encryptToken(token.access_token, cfg.tokenKey),
      refresh_token_ciphertext: await encryptToken(token.refresh_token, cfg.tokenKey),
      token_expires_at: new Date(Date.now() + Number(token.expires_in || 21600) * 1000).toISOString(),
      status: "connected", connected_by: pending.initiated_by, last_validated_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: "marketplace_user_id" });
    if (saveError) {
      console.error("[mercadolivre-oauth] secure token persistence failed", saveError.message);
      return html("A conta foi autorizada, mas não foi possível guardar as credenciais de forma segura.", 500);
    }
    return html("Conta Mercado Livre conectada com sucesso: " + String(profile.nickname || token.user_id) + ".");
  }

  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const actor = await actorFromRequest(req, sb);
  if (!actor) return json({ error: "Sessão inválida." }, 401);
  if (!(await isAdmin(sb, actor.id))) return json({ error: "Apenas administradores podem gerir a integração." }, 403);
  const body = await req.json().catch(() => ({}));
  if (body?.action === "save_config") {
    const appId = String(body.app_id || "").trim();
    const secret = String(body.app_secret || "").trim();
    const redirect = String(body.redirect_uri || "").trim();
    if (!/^\d{5,20}$/.test(appId)) return json({ error: "App ID inválido (apenas números)." }, 400);
    if (!redirect.startsWith("https://") || redirect.length > 300) return json({ error: "Redirect URI deve começar por https://." }, 400);
    const { data: cur } = await sb.from("meli_app_config").select("app_secret, token_key").eq("id", 1).maybeSingle();
    const finalSecret = secret || cur?.app_secret || "";
    if (finalSecret.length < 10) return json({ error: "Informe o Secret Key da aplicação." }, 400);
    let tokenKey = cur?.token_key || "";
    if (!tokenKey) tokenKey = bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
    const { error: cfgError } = await sb.from("meli_app_config").upsert({
      id: 1, app_id: appId, app_secret: finalSecret, redirect_uri: redirect, token_key: tokenKey,
      updated_by: actor.id, updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (cfgError) return json({ error: "Não foi possível guardar. Aplique o SQL da tabela meli_app_config." }, 500);
    return json({ ok: true });
  }
  if (body?.action === "status") {
    const { data, error } = await sb.from("meli_seller_accounts")
      .select("id, marketplace_user_id, nickname, country_id, scopes, status, token_expires_at, last_validated_at, created_at")
      .order("created_at", { ascending: false });
    if (error) return json({ error: "Não foi possível consultar as contas Mercado Livre." }, 500);
    return json({ configured: configured(), redirect_uri: REDIRECT_URI || null, app_id: APP_ID || null, has_secret: Boolean(APP_SECRET), source: cfg.source, accounts: data || [] });
  }
  if (body?.action !== "start") return json({ error: "Acção inválida." }, 400);
  if (!configured()) return json({ error: "Guarde primeiro as credenciais da aplicação no painel." }, 503);
  const stateBytes = crypto.getRandomValues(new Uint8Array(32));
  const state = bytesToBase64(stateBytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const { error } = await sb.from("meli_oauth_states").insert({
    state_hash: await hashState(state), initiated_by: actor.id,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  });
  if (error) return json({ error: "Não foi possível iniciar a autorização." }, 500);
  const authUrl = new URL("https://auth.mercadolivre.com.br/authorization");
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", APP_ID);
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("state", state);
  return json({ authorization_url: authUrl.toString(), expires_in: 600 });
}));
