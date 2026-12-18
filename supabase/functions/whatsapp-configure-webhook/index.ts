import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Reconfigura o webhook da Evolution API de uma caixa de WhatsApp apontando para a Edge Function receptora.
// Só administradores. Body: { inbox_id, action?: "configure" | "status" }  (padrão: configure)
//   configure -> POST /webhook/set/{instance} (formato v2; cai para o formato v1 se a API recusar) e confere com /webhook/find
//   status    -> GET  /instance/connectionState/{instance} e atualiza o status da caixa
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getInboxSecrets } from "../_shared/inbox-secrets.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const EVENTS = ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE", "QRCODE_UPDATED"];

async function astraRequest(method: string, url: string, key: string, clientId: string, body?: unknown) {
  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-API-Key": key, "X-Client-Id": clientId },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const raw = await response.text();
    let data: any = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    return { ok: false, status: 0, data: error instanceof Error ? error.message : String(error) };
  }
}

function astraApiBase(value: string): string {
  const base = value.replace(/\/+$/, "");
  return base.endsWith("/api") ? base : base + "/api";
}

// URL pública que a Evolution (em outro servidor) consegue alcançar. PUBLIC_FUNCTIONS_URL tem prioridade.
function webhookBase(): string {
  const explicit = Deno.env.get("PUBLIC_FUNCTIONS_URL") || Deno.env.get("SUPABASE_PUBLIC_URL") || Deno.env.get("API_EXTERNAL_URL");
  const base = (explicit || Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  return /\/functions\/v1$/.test(base) ? base : `${base}/functions/v1`;
}

async function goEvo(method: string, url: string, key: string, instanceId: string, body?: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json", apikey: key };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(instanceId)) headers.instanceId = instanceId;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
    const raw = await response.text();
    let data: any = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    return { ok: false, status: 0, data: error instanceof Error ? error.message : String(error) };
  } finally { clearTimeout(timer); }
}

async function evo(method: string, url: string, key: string, body?: unknown) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", apikey: key }, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    const text = await r.text();
    let data: any = null; try { data = JSON.parse(text); } catch { data = text; }
    return { ok: r.ok, status: r.status, data };
  } catch (e: any) {
    return { ok: false, status: 0, data: e?.name === "AbortError" ? "tempo esgotado" : (e?.message || "falha de rede") };
  } finally { clearTimeout(t); }
}

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { inbox_id, action = "configure", chatwoot: chatwootCfg } = await req.json().catch(() => ({}));
    if (!inbox_id) return json({ error: "inbox_id é obrigatório" }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", inbox_id).maybeSingle();
    if (!inbox) return json({ error: "Caixa não encontrada" }, 404);

    const secrets = await getInboxSecrets(sb, inbox);

    // AstraCalls e CHCall são a mesma API (mesmo servidor, mesmas rotas /api/sessions/{sid}/...).
    if (inbox.provider === "astracall_api" || inbox.provider === "chcall_api") {
      if (!secrets.evolutionApiKey) return json({ ok: false, error: "API Key AstraCall não configurada nesta caixa." }, 400);
      if (!inbox.evolution_api_url || !inbox.instance_name) return json({ ok: false, error: "URL do servidor e sessão existente são obrigatórias." }, 400);
      if (action === "configure" && !secrets.webhookSecret) return json({ ok: false, error: "Segredo do webhook não encontrado nesta caixa." }, 400);
      const base = astraApiBase(String(inbox.evolution_api_url));
      const clientId = `bebrave-${inbox.id}`;
      const listed = await astraRequest("GET", base + "/sessions", secrets.evolutionApiKey, clientId);
      if (!listed.ok) return json({ ok: false, error: `AstraCall respondeu HTTP ${listed.status} ao consultar sessões.`, detail: listed.data }, 502);
      const sessions = Array.isArray(listed.data) ? listed.data : Array.isArray(listed.data?.sessions) ? listed.data.sessions : [];
      const target = String(inbox.instance_name).trim().toLowerCase();
      const session = sessions.find((item: any) => String(item?.id || "").trim().toLowerCase() === target || String(item?.name || "").trim().toLowerCase() === target);
      if (!session) return json({ ok: false, connected: false, error: "A sessão informada não foi encontrada no AstraCall. Confirme o nome ou ID da sessão existente; nenhuma sessão foi criada." }, 404);
      const sid = String(session.id || inbox.instance_name);
      if (action === "status") {
        const state = String(session.state || (session.paired ? "open" : "disconnected")).toLowerCase();
        const connected = session.paired === true || state === "open" || state === "connected" || Boolean(session.jid);
        await sb.from("whatsapp_inboxes").update({ status: connected ? "connected" : state === "connecting" ? "connecting" : "disconnected" }).eq("id", inbox_id);
        return json({ ok: true, connected, provider: "astracall_api", state, session_id: sid, session_name: session.name || null });
      }
      if (action === "pair") {
        const paired = await astraRequest("POST", base + `/sessions/${encodeURIComponent(sid)}/pair`, secrets.evolutionApiKey, clientId);
        if (!paired.ok) return json({ ok: false, error: `AstraCall respondeu HTTP ${paired.status} ao solicitar o QR de pareamento.`, detail: paired.data }, 502);
        await sb.from("whatsapp_inboxes").update({ status: "connecting" }).eq("id", inbox_id);
        return json({ ok: true, provider: "astracall_api", pairing_requested: true, message: "Pedido de pareamento aceite. O QR será actualizado pelo webhook quando o servidor o enviar." });
      }
      if (action === "configure") {
        const url = `${webhookBase()}/whatsapp-webhook?inbox=${inbox_id}&secret=${encodeURIComponent(secrets.webhookSecret)}`;
        const configured = await astraRequest("POST", base + `/sessions/${encodeURIComponent(sid)}/webhook`, secrets.evolutionApiKey, clientId, { url });
        if (!configured.ok) return json({ ok: false, error: `AstraCall respondeu HTTP ${configured.status} ao registar o webhook.`, detail: configured.data }, 502);
        return json({ ok: true, provider: "astracall_api", configured: true, url: url.replace(secrets.webhookSecret, "***"), message: "Webhook registado na sessão existente." });
      }
      // Integração nativa AstraCalls ⇄ Chatwoot (POST/GET/DELETE /api/sessions/{sid}/chatwoot).
      // O Access Token do Chatwoot só passa por aqui rumo ao AstraCalls: não é guardado nem devolvido.
      if (action === "chatwoot_get" || action === "chatwoot_save" || action === "chatwoot_disconnect") {
        const chatwootUrl = base + `/sessions/${encodeURIComponent(sid)}/chatwoot`;
        const webhookUrl = chatwootUrl + "/webhook";
        if (action === "chatwoot_get") {
          const got = await astraRequest("GET", chatwootUrl, secrets.evolutionApiKey, clientId);
          if (!got.ok) return json({ ok: false, error: `AstraCalls respondeu HTTP ${got.status} ao consultar a integração Chatwoot.`, detail: got.data }, 502);
          const cw = got.data?.chatwoot || {};
          return json({ ok: true, enabled: got.data?.enabled === true, webhook_url: webhookUrl, session_id: sid,
            chatwoot: { url: cw.url || "", account_id: cw.account_id ?? "", inbox_id: cw.inbox_id ?? "", inbox_identifier: cw.inbox_identifier || "",
              has_token: Boolean(cw.account_token), mirror_api: cw.mirror_api === true, import_history: cw.import_history === true, import_history_days: cw.import_history_days ?? 30,
              groups: cw.groups === true, sign_msg: cw.sign_msg === true, always_online: cw.always_online === true, read_messages: cw.read_messages === true } });
        }
        if (action === "chatwoot_disconnect") {
          const gone = await astraRequest("DELETE", chatwootUrl, secrets.evolutionApiKey, clientId);
          if (!gone.ok) return json({ ok: false, error: `AstraCalls respondeu HTTP ${gone.status} ao desconectar o Chatwoot.`, detail: gone.data }, 502);
          return json({ ok: true, disconnected: true });
        }
        const input = (chatwootCfg && typeof chatwootCfg === "object" ? chatwootCfg : {}) as Record<string, any>;
        const cwUrl = String(input.url || "").trim().replace(/\/+$/, "");
        try { if (new URL(cwUrl).protocol !== "https:" && new URL(cwUrl).protocol !== "http:") throw new Error("protocolo"); } catch { return json({ ok: false, error: "URL do Chatwoot inválida (ex.: https://chat.seudominio.com)." }, 400); }
        const accountId = Number(input.account_id), inboxId = Number(input.inbox_id);
        if (!Number.isInteger(accountId) || accountId <= 0) return json({ ok: false, error: "Account ID inválido." }, 400);
        if (!Number.isInteger(inboxId) || inboxId <= 0) return json({ ok: false, error: "Inbox ID inválido." }, 400);
        const identifier = String(input.inbox_identifier || "").trim();
        if (!identifier) return json({ ok: false, error: "Inbox Identifier é obrigatório." }, 400);
        const days = Math.min(3650, Math.max(1, Number(input.import_history_days) || 30));
        const payload: Record<string, unknown> = {
          url: cwUrl, account_id: accountId, inbox_id: inboxId, inbox_identifier: identifier,
          mirror_api: input.mirror_api === true, import_history: input.import_history === true, import_history_days: days,
        };
        const token = String(input.account_token || "").trim();
        if (token) payload.account_token = token; // ausente = o AstraCalls mantém o token actual
        const saved = await astraRequest("POST", chatwootUrl, secrets.evolutionApiKey, clientId, payload);
        if (!saved.ok) return json({ ok: false, error: `AstraCalls respondeu HTTP ${saved.status} ao guardar a integração Chatwoot.`, detail: saved.data }, saved.status === 400 ? 400 : 502);
        return json({ ok: true, saved: true, webhook_url: webhookUrl });
      }
      return json({ ok: false, error: "Acção AstraCall não suportada." }, 400);
    }

    if (inbox.provider === "go_evolution_api") {
      if (!secrets.evolutionApiKey) return json({ ok: false, error: "Token GoEvolution não configurado nesta caixa." }, 400);
      if (!inbox.evolution_api_url || !inbox.instance_name) return json({ ok: false, error: "URL do servidor e instanceId da sessão existente são obrigatórios." }, 400);
      if (!secrets.webhookSecret) return json({ ok: false, error: "Segredo do webhook não encontrado nesta caixa." }, 400);
      const base = String(inbox.evolution_api_url).replace(/\/+$/, "");
      const instanceId = String(inbox.instance_name).trim();
      const request = (method: string, path: string, body?: unknown) =>
        goEvo(method, base + path, secrets.evolutionApiKey, instanceId, body);
      if (action === "status") {
        const status = await request("GET", "/instance/status");
        if (!status.ok) return json({ ok: false, connected: false, error: `GoEvolution respondeu HTTP ${status.status} ao consultar o estado.`, detail: status.data }, 502);
        const state = status.data?.data || status.data || {};
        const connected = state.Connected === true || state.connected === true;
        const loggedIn = state.LoggedIn === true || state.loggedIn === true;
        const statusValue = loggedIn ? "connected" : connected ? "connecting" : "disconnected";
        await sb.from("whatsapp_inboxes").update({ status: statusValue, ...(loggedIn ? { qr_code: null } : {}) }).eq("id", inbox_id);
        return json({ ok: true, provider: "go_evolution_api", connected, logged_in: loggedIn, state: statusValue });
      }
      if (action === "pair") {
        const connect = await request("POST", "/instance/connect", {});
        if (!connect.ok) return json({ ok: false, error: `GoEvolution respondeu HTTP ${connect.status} ao iniciar o pareamento da sessão existente.`, detail: connect.data }, 502);
        const qr = await request("GET", "/instance/qr");
        if (!qr.ok) return json({ ok: false, error: `A sessão iniciou, mas o QR não ficou disponível (HTTP ${qr.status}).`, detail: qr.data }, 502);
        const q = qr.data?.data || qr.data || {};
        const qrCode = typeof q.qrcode === "string" && q.qrcode.startsWith("data:") ? q.qrcode : null;
        const pairingCode = typeof q.pairingCode === "string" ? q.pairingCode : typeof q.code === "string" ? q.code : null;
        await sb.from("whatsapp_inboxes").update({ status: "connecting", ...(qrCode ? { qr_code: qrCode } : {}) }).eq("id", inbox_id);
        return json({ ok: true, provider: "go_evolution_api", pairing_requested: true, qr_code: qrCode, pairing_code: pairingCode });
      }
      if (action === "configure") {
        const webhookUrl = `${webhookBase()}/whatsapp-webhook?inbox=${inbox_id}&secret=${encodeURIComponent(secrets.webhookSecret)}`;
        const configured = await request("POST", "/instance/connect", {
          webhookUrl,
          subscribe: ["MESSAGE", "READ_RECEIPT"],
          immediate: true,
        });
        if (!configured.ok) return json({ ok: false, error: `GoEvolution respondeu HTTP ${configured.status} ao configurar o webhook.`, detail: configured.data }, 502);
        return json({ ok: true, provider: "go_evolution_api", configured: true, events: ["MESSAGE", "READ_RECEIPT"], url: webhookUrl.replace(secrets.webhookSecret, "***"), message: "Webhook configurado na instância existente." });
      }
      return json({ ok: false, error: "Acção GoEvolution não suportada." }, 400);
    }

    if (inbox.provider === "chcall_api") {
      if (action !== "status" && action !== "configure") {
        return json({ ok: false, error: "Acção CHCall não suportada. Use status ou configure." }, 400);
      }

      // CHCall/Chatwoot é uma integração de dois lados: o NexusPro fornece
      // credenciais ao CHCall e recebe o webhook que o administrador copia
      // do painel CHCall. Não existe endpoint público documentado para testar
      // remotamente a instalação, por isso esta rotina valida apenas a
      // configuração local e nunca declara a ligação externa como activa.
      const required = [
        ["Account ID", secrets.chcallAccountId],
        ["Inbox ID", secrets.chcallInboxId],
        ["Access Token", secrets.chcallAccessToken],
        ["Inbox Identifier", secrets.chcallInboxIdentifier],
      ] as const;
      const missing = required.filter(([, value]) => !String(value || "").trim()).map(([label]) => label);
      if (missing.length) {
        return json({ ok: false, provider: "chcall_api", configured: false, error: "Configuração CHCall incompleta.", missing }, 400);
      }

      const callback = String(secrets.chcallWebhookUrl || "").trim();
      if (secrets.chcallEnabled && !callback) {
        return json({ ok: false, provider: "chcall_api", configured: false, error: "A integração está marcada como activa, mas falta o webhook recebido do CHCall." }, 400);
      }
      if (callback) {
        try {
          const parsed = new URL(callback);
          if (parsed.protocol !== "https:") {
            return json({ ok: false, provider: "chcall_api", configured: false, error: "O webhook CHCall tem de utilizar HTTPS." }, 400);
          }
        } catch {
          return json({ ok: false, provider: "chcall_api", configured: false, error: "O endereço de webhook CHCall não é uma URL válida." }, 400);
        }
      }

      const ready = secrets.chcallEnabled === true && Boolean(callback);
      return json({
        ok: true,
        provider: "chcall_api",
        configured: true,
        integration_enabled: secrets.chcallEnabled === true,
        external_webhook_received: Boolean(callback),
        ready_for_test: ready,
        external_connection_verified: false,
        message: ready
          ? "Configuração local completa. Falta validar a comunicação real com o CHCall usando uma caixa de homologação."
          : "Credenciais locais válidas. Conclua a configuração dos dois lados no painel CHCall e active a integração quando estiver pronta.",
      });
    }

    if (inbox.provider === "meta_cloud_api") {
      if (!secrets.metaAccessToken || !secrets.metaPhoneNumberId || !secrets.metaApiVersion || !secrets.metaAppSecret) {
        return json({ ok: false, error: "Credenciais da Meta Cloud API incompletas. Configure Access Token, Phone Number ID, versão Graph API e App Secret." }, 400);
      }
      if (!/^v[0-9]+\.[0-9]+$/.test(secrets.metaApiVersion)) {
        return json({ ok: false, error: "Versão Graph API inválida." }, 400);
      }

      if (action === "configure") {
        if (!secrets.webhookSecret) {
          return json({ ok: false, error: "Segredo de verificação do webhook não configurado nesta caixa." }, 400);
        }
        const callbackUrl = `${webhookBase()}/whatsapp-webhook?inbox=${encodeURIComponent(inbox_id)}&secret=${encodeURIComponent(secrets.webhookSecret)}`;
        return json({
          ok: true,
          provider: "meta_cloud_api",
          configured: false,
          callback_url: callbackUrl,
          verify_token: secrets.webhookSecret,
          app_secret_configured: true,
          phone_number_id: secrets.metaPhoneNumberId,
          instructions: "Use este callback e verify token no painel Meta Developers. Configure apenas uma vez por aplicação. Para cada número adicional da mesma aplicação, grave o respectivo Phone Number ID e o mesmo App Secret na caixa correspondente. A validação da assinatura será partilhada pelo callback.",
          requires_meta_dashboard_subscription: true,
          waba_id_configured: Boolean(secrets.metaWabaId),
          requires_waba_subscription: !secrets.metaWabaId,
        });
      }

      if (action === "subscribe") {
        if (!secrets.metaWabaId) {
          return json({ ok: false, error: "WABA ID não configurado. Guarde o ID da conta WhatsApp Business nesta caixa antes de subscrever." }, 400);
        }
        const subscription = await fetch(
          `https://graph.facebook.com/${secrets.metaApiVersion}/${encodeURIComponent(secrets.metaWabaId)}/subscribed_apps`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${secrets.metaAccessToken}` },
            signal: AbortSignal.timeout(15000),
          },
        );
        const subscriptionData = await subscription.json().catch(() => ({}));
        if (!subscription.ok || subscriptionData?.success !== true) {
          return json({
            ok: false,
            subscribed: false,
            error: subscriptionData?.error?.message || `Meta Graph API recusou a subscrição (HTTP ${subscription.status}). Confirme a permissão whatsapp_business_management do token.`,
          }, 502);
        }
        return json({
          ok: true,
          subscribed: true,
          provider: "meta_cloud_api",
          waba_id: secrets.metaWabaId,
          message: "Aplicação subscrita à conta WhatsApp Business. O callback e o campo messages também têm de estar configurados no Meta Developers.",
        });
      }

      if (action !== "status") {
        return json({ ok: false, error: "Acção Meta não suportada. Use configure, subscribe ou status." }, 400);
      }
      const check = await fetch(
        `https://graph.facebook.com/${secrets.metaApiVersion}/${encodeURIComponent(secrets.metaPhoneNumberId)}?fields=id,display_phone_number,verified_name`,
        { headers: { Authorization: `Bearer ${secrets.metaAccessToken}` }, signal: AbortSignal.timeout(15000) },
      );
      const data = await check.json().catch(() => ({}));
      if (!check.ok) {
        await sb.from("whatsapp_inboxes").update({ status: "disconnected" }).eq("id", inbox_id);
        return json({ ok: false, connected: false, error: data?.error?.message || `Meta Graph API respondeu HTTP ${check.status}` }, 502);
      }
      let subscribedAppsCount: number | null = null;
      if (secrets.metaWabaId) {
        const subscriptions = await fetch(
          `https://graph.facebook.com/${secrets.metaApiVersion}/${encodeURIComponent(secrets.metaWabaId)}/subscribed_apps`,
          { headers: { Authorization: `Bearer ${secrets.metaAccessToken}` }, signal: AbortSignal.timeout(15000) },
        );
        const subscriptionsData = await subscriptions.json().catch(() => ({}));
        if (subscriptions.ok && Array.isArray(subscriptionsData?.data)) subscribedAppsCount = subscriptionsData.data.length;
      }
      await sb.from("whatsapp_inboxes").update({
        status: "connected",
        phone_number: data.display_phone_number || inbox.phone_number,
      }).eq("id", inbox_id);
      return json({
        ok: true,
        connected: true,
        provider: "meta_cloud_api",
        phone_number: data.display_phone_number || null,
        verified_name: data.verified_name || null,
        waba_id_configured: Boolean(secrets.metaWabaId),
        waba_subscribed_apps_count: subscribedAppsCount,
      });
    }

    if (!secrets.evolutionApiKey) return json({ error: "Caixa sem chave da Evolution API." }, 400);
    if (!secrets.webhookSecret) return json({ error: "Caixa sem segredo de webhook. Recrie a caixa." }, 400);

    const base = String(inbox.evolution_api_url).replace(/\/+$/, "");
    const inst = encodeURIComponent(inbox.instance_name);

    if (action === "status") {
      const r = await evo("GET", `${base}/instance/connectionState/${inst}`, secrets.evolutionApiKey);
      const state = r.data?.instance?.state || r.data?.state || null;
      if (r.ok && state) await sb.from("whatsapp_inboxes").update({ status: state === "open" ? "connected" : state === "connecting" ? "connecting" : "disconnected" }).eq("id", inbox_id);
      return json({ ok: r.ok, state, http: r.status, detail: r.ok ? undefined : r.data });
    }

    const url = `${webhookBase()}/whatsapp-webhook?inbox=${inbox_id}&secret=${encodeURIComponent(secrets.webhookSecret)}`;
    // Formato v2 (webhook aninhado) e, se recusar, v1 (campos na raiz).
    let r = await evo("POST", `${base}/webhook/set/${inst}`, secrets.evolutionApiKey, {
      webhook: { enabled: true, url, webhookByEvents: false, webhookBase64: false, events: EVENTS },
    });
    let formato = "v2";
    if (!r.ok && (r.status === 400 || r.status === 422)) {
      r = await evo("POST", `${base}/webhook/set/${inst}`, secrets.evolutionApiKey, { enabled: true, url, webhook_by_events: false, webhook_base64: false, events: EVENTS });
      formato = "v1";
    }
    if (!r.ok) return json({ ok: false, error: `A Evolution API recusou a configuração (HTTP ${r.status}).`, detail: r.data }, 502);

    // Confere o que ficou gravado (sem devolver o segredo).
    const check = await evo("GET", `${base}/webhook/find/${inst}`, secrets.evolutionApiKey);
    const cfg = check.data?.webhook || check.data || {};
    const savedUrl: string = cfg.url || "";
    const verified = check.ok && savedUrl.includes(`/whatsapp-webhook?inbox=${inbox_id}`) && (cfg.enabled !== false);
    return json({
      ok: true, formato, verified,
      url: url.replace(secrets.webhookSecret, "***"),
      events: cfg.events || EVENTS,
      aviso: verified ? undefined : "A Evolution aceitou, mas não confirmou a URL ao consultar. Verifique no painel da Evolution.",
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
