// Credenciais da aplicação Mercado Livre: variáveis de ambiente têm prioridade;
// se não existirem, usa a tabela meli_app_config (acesso só com service role).
export interface MeliConfig { appId: string; appSecret: string; redirectUri: string; tokenKey: string; source: "env" | "db" | "none" }

export async function loadMeliConfig(sb: any): Promise<MeliConfig> {
  const env: MeliConfig = {
    appId: Deno.env.get("MELI_APP_ID") || "",
    appSecret: Deno.env.get("MELI_APP_SECRET") || "",
    redirectUri: Deno.env.get("MELI_REDIRECT_URI") || "",
    tokenKey: Deno.env.get("MELI_TOKEN_ENCRYPTION_KEY") || "",
    source: "env",
  };
  if (env.appId && env.appSecret && env.redirectUri && env.tokenKey) return env;
  try {
    const { data } = await sb.from("meli_app_config").select("app_id, app_secret, redirect_uri, token_key").eq("id", 1).maybeSingle();
    if (data) {
      return {
        appId: env.appId || data.app_id || "",
        appSecret: env.appSecret || data.app_secret || "",
        redirectUri: env.redirectUri || data.redirect_uri || "",
        tokenKey: env.tokenKey || data.token_key || "",
        source: "db",
      };
    }
  } catch (_e) { /* tabela ainda não existe */ }
  return { ...env, source: env.appId ? "env" : "none" };
}

export function meliConfigured(c: MeliConfig) {
  return Boolean(c.appId && c.appSecret && c.redirectUri.startsWith("https://") && c.tokenKey);
}
