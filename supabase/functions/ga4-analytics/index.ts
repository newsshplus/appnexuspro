import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { getSecret } from "../_shared/secrets.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

type ServiceAccount = {
  client_email?: string;
  private_key?: string;
  token_uri?: string;
};

type ReportRow = {
  dimensionValues?: Array<{ value?: string }>;
  metricValues?: Array<{ value?: string }>;
};

let cachedToken: { value: string; expiresAt: number; accountEmail: string } | null = null;

const encodeBase64Url = (value: string | Uint8Array) => {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
};

const decodePem = (pem: string) => {
  const base64 = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

async function getAccessToken(account: ServiceAccount): Promise<string> {
  if (
    cachedToken &&
    cachedToken.accountEmail === account.client_email &&
    cachedToken.expiresAt > Date.now() + 60_000
  ) return cachedToken.value;
  if (!account.client_email || !account.private_key) {
    throw new Error("A conta de serviço Google está incompleta.");
  }

  // Endereço fixo: o arquivo enviado não escolhe para onde a assinatura vai.
  const tokenUri = "https://oauth2.googleapis.com/token";
  if (tokenUri !== "https://oauth2.googleapis.com/token") {
    throw new Error("Endpoint OAuth da conta de serviço não permitido.");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = encodeBase64Url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/analytics.readonly",
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claims;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    decodePem(account.private_key.replace(/\\n/g, "\n")),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  ));
  const assertion = unsigned + "." + encodeBase64Url(signature);
  const tokenResponse = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || typeof tokenData.access_token !== "string") {
    console.error("[ga4] Falha na troca OAuth:", tokenResponse.status, tokenData.error || "sem detalhe");
    throw new Error("Não foi possível autenticar na Google Analytics. Verifique a conta de serviço e as permissões.");
  }
  cachedToken = {
    value: tokenData.access_token,
    expiresAt: Date.now() + Math.max(60, Number(tokenData.expires_in || 3600)) * 1000,
    accountEmail: account.client_email,
  };
  return cachedToken.value;
}

type Ga4Configuration =
  | { configured: false; missing: string[] }
  | { configured: true; account: ServiceAccount; propertyId: string };

const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

/** Variável do servidor tem prioridade; sem ela, vale o que o administrador salvou na tela do GA4. */
async function readConfiguration(): Promise<Ga4Configuration> {
  const sb = admin();
  const [rawAccount = "", savedId = ""] = await Promise.all([getSecret(sb, "ga4_service_account_json"), getSecret(sb, "ga4_property_id")]);
  return parseConfiguration(rawAccount, String(savedId).trim());
}

function parseConfiguration(rawAccount: string, propertyId: string): Ga4Configuration {
  if (!rawAccount || !propertyId) {
    return { configured: false, missing: [
      ...(!rawAccount ? ["GA4_SERVICE_ACCOUNT_JSON"] : []),
      ...(!propertyId ? ["GA4_PROPERTY_ID"] : []),
    ] };
  }
  let account: ServiceAccount;
  try {
    account = JSON.parse(rawAccount);
  } catch {
    throw new Error("O arquivo da conta de serviço não é um JSON válido.");
  }
  if (!/^\d+$/.test(propertyId)) throw new Error("O ID da propriedade tem só números. O código que começa com G- é outro.");
  if (!account.client_email || !account.private_key) throw new Error("Este não é o arquivo da conta de serviço: faltam client_email e private_key.");
  return { configured: true, account, propertyId };
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getDateRange(body: Record<string, unknown>) {
  const startDate = body.startDate;
  const endDate = body.endDate;
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
    throw new Error("Período inválido. Informe datas no formato AAAA-MM-DD.");
  }
  const span = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000;
  if (span > 366) throw new Error("O período máximo permitido é de 367 dias.");
  return { startDate, endDate };
}

async function requestReport(
  propertyId: string,
  accessToken: string,
  startDate: string,
  endDate: string,
  dimensions: string[],
  metrics: string[],
  extra: { limit?: number; filter?: { field: string; value: string } } = {},
) {
  const response = await fetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: dimensions.map((name) => ({ name })),
        metrics: metrics.map((name) => ({ name })),
        limit: extra.limit ?? 100,
        keepEmptyRows: false,
        ...(extra.filter ? { dimensionFilter: { filter: { fieldName: extra.filter.field, stringFilter: { matchType: "EXACT", value: extra.filter.value } } } } : {}),
        ...(dimensions.length > 0 && dimensions[0] !== "date"
          ? { orderBys: [{ metric: { metricName: metrics[0] }, desc: true }] }
          : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const googleMessage = data?.error?.message || "Erro desconhecido";
    console.error("[ga4] runReport falhou:", response.status, googleMessage);
    const message = response.status === 403
      ? "A conta de serviço não tem acesso à propriedade GA4 ou a Data API não está activada."
      : response.status === 429
      ? "A Google Analytics limitou temporariamente as consultas. Aguarde e tente novamente."
      : response.status === 400
      ? "A Google Analytics rejeitou a consulta. Verifique a configuração da propriedade."
      : "Não foi possível consultar a Google Analytics.";
    throw new Error(message);
  }
  return data;
}

function rowsToObjects(
  rows: ReportRow[] = [],
  dimensions: string[],
  metrics: string[],
) {
  return rows.map((row) => {
    const result: Record<string, string | number> = {};
    dimensions.forEach((name, index) => {
      result[name] = row.dimensionValues?.[index]?.value ?? "";
    });
    metrics.forEach((name, index) => {
      const value = Number(row.metricValues?.[index]?.value ?? 0);
      result[name] = Number.isFinite(value) ? value : 0;
    });
    return result;
  });
}

async function requestRealtime(propertyId: string, accessToken: string) {
  const response = await fetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runRealtimeReport`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ metrics: [{ name: "activeUsers" }] }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("[ga4] runRealtimeReport falhou:", response.status, data?.error?.message || "sem detalhe");
    throw new Error(response.status === 403 ? "O Google recusou: dê acesso de Leitor ao e-mail da conta de serviço na propriedade do GA4 e ative a Google Analytics Data API." : "Não foi possível consultar o GA4 em tempo real. Confira o ID da propriedade.");
  }
  const value = Number(data.rows?.[0]?.metricValues?.[0]?.value ?? 0);
  return { activeUsers: Number.isFinite(value) ? value : 0, windowMinutes: 30 };
}

async function buildDashboard(propertyId: string, accessToken: string, startDate: string, endDate: string) {
  const specs = [
    { key: "overview", dimensions: [], metrics: ["activeUsers", "newUsers", "sessions", "screenPageViews", "eventCount", "conversions", "totalRevenue"] },
    { key: "daily", dimensions: ["date"], metrics: ["activeUsers", "sessions", "conversions"] },
    { key: "channels", dimensions: ["sessionDefaultChannelGroup"], metrics: ["sessions", "activeUsers", "conversions", "totalRevenue"] },
    { key: "campaigns", dimensions: ["sessionCampaignName"], metrics: ["sessions", "activeUsers", "conversions", "totalRevenue"] },
    { key: "landingPages", dimensions: ["landingPagePlusQueryString"], metrics: ["sessions", "activeUsers", "conversions"] },
    { key: "countries", dimensions: ["country"], metrics: ["activeUsers", "sessions"] },
    { key: "devices", dimensions: ["deviceCategory"], metrics: ["activeUsers", "sessions"] },
  ];

  const [reports, realtime] = await Promise.all([
    Promise.all(specs.map((spec) =>
      requestReport(propertyId, accessToken, startDate, endDate, spec.dimensions, spec.metrics)
    )),
    requestRealtime(propertyId, accessToken),
  ]);

  const overviewData = reports[0];
  const overview: Record<string, number> = {};
  (overviewData.metricHeaders || []).forEach((header: { name: string }, index: number) => {
    const value = Number(overviewData.rows?.[0]?.metricValues?.[index]?.value ?? 0);
    overview[header.name] = Number.isFinite(value) ? value : 0;
  });

  return {
    configured: true,
    period: { startDate, endDate },
    currencyCode: overviewData.metadata?.currencyCode || null,
    realtime,
    overview,
    daily: rowsToObjects(reports[1].rows, specs[1].dimensions, specs[1].metrics),
    channels: rowsToObjects(reports[2].rows, specs[2].dimensions, specs[2].metrics),
    campaigns: rowsToObjects(reports[3].rows, specs[3].dimensions, specs[3].metrics),
    landingPages: rowsToObjects(reports[4].rows, specs[4].dimensions, specs[4].metrics),
    countries: rowsToObjects(reports[5].rows, specs[5].dimensions, specs[5].metrics),
    devices: rowsToObjects(reports[6].rows, specs[6].dimensions, specs[6].metrics),
    dataNotes: [
      "Os dados seguem a identidade de relatórios e as definições da propriedade GA4.",
      "A API pode aplicar limites de privacidade, amostragem ou thresholding conforme a propriedade.",
      "Os resultados são agregados e não identificam visitantes individuais.",
    ],
  };
}

/** Por página: visitas, chegadas pela busca do Google e idas ao carrinho. Serve para cruzar com as vendas de cada produto. */
async function buildPages(propertyId: string, accessToken: string, startDate: string, endDate: string) {
  const ask = (dimension: string, metrics: string[], filter?: { field: string; value: string }) =>
    requestReport(propertyId, accessToken, startDate, endDate, [dimension], metrics, { limit: 10_000, filter }).then((r) => rowsToObjects(r.rows, [dimension], metrics));
  const [pages, organic, carts] = await Promise.all([
    ask("pagePath", ["activeUsers", "screenPageViews"]),
    ask("landingPage", ["sessions"], { field: "sessionDefaultChannelGroup", value: "Organic Search" }),
    ask("pagePath", ["eventCount"], { field: "eventName", value: "add_to_cart" }),
  ]);
  return {
    configured: true,
    period: { startDate, endDate },
    pages: pages.map((r) => ({ path: r.pagePath, users: r.activeUsers, views: r.screenPageViews })),
    organic: organic.map((r) => ({ path: r.landingPage, sessions: r.sessions })),
    carts: carts.map((r) => ({ path: r.pagePath, adds: r.eventCount })),
  };
}

serve(withAuth("admin", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    // Testa no Google antes de guardar. A chave nunca volta para a tela.
    if (body.action === "save-config") {
      const raw = String(body.account || "").trim(), id = String(body.propertyId || "").trim();
      if (raw.length > 20_000) throw new Error("Arquivo grande demais para uma conta de serviço.");
      const next = parseConfiguration(raw, id);
      if (!next.configured) throw new Error("Envie o arquivo JSON e o ID da propriedade.");
      cachedToken = null;
      await requestRealtime(id, await getAccessToken(next.account));
      const now = new Date().toISOString();
      const { error } = await admin().from("system_settings").upsert([{ key: "ga4_service_account_json", value: raw, updated_at: now }, { key: "ga4_property_id", value: id, updated_at: now }], { onConflict: "key" });
      if (error) throw new Error(`O Google aceitou, mas não consegui salvar: ${error.message}`);
      return json({ configured: true, saved: true, propertyId: id });
    }
    const config = await readConfiguration();
    if (!config.configured) return json(config);
    if (body.action === "status") return json({ configured: true, propertyId: config.propertyId });

    const { startDate, endDate } = getDateRange(body);
    const accessToken = await getAccessToken(config.account);
    if (body.action === "dashboard") {
      return json(await buildDashboard(config.propertyId, accessToken, startDate, endDate));
    }
    if (body.action === "pages") return json(await buildPages(config.propertyId, accessToken, startDate, endDate));
    return json({ error: "Acção não suportada." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno ao consultar GA4.";
    return json({ error: message }, 400);
  }
}));
