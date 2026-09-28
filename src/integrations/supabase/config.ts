/**
 * Configuração central do Supabase (instância self-hosted).
 *
 * O build de produção (Lovable) não injeta VITE_SUPABASE_* por padrão. Quando a
 * variável falta, o fetchava uma URL relativa ("undefined/functions/v1/..."),
 * a SPA respondia `index.html` e o `response.json()` estourava com
 * "Unexpected token '<' , "<!doctype "... is not valid JSON".
 *
 * Por isso toda leitura de env passa por aqui, com fallback explícito para a
 * instância self-hosted.
 */

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

export const FALLBACK_SUPABASE_URL = "https://spnexuspro.nextsolutions.pt";

export const FALLBACK_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.ewogICJyb2xlIjogImFub24iLAogICJpc3MiOiAic3VwYWJhc2UiLAogICJpYXQiOiAxNzE1MDUwODAwLAogICJleHAiOiAxODcyODE3MjAwCn0.BWi2V8aiMRO0lvqju-YWU_wF88_llb2NlA03GnaTRFc";

const trimTrailingSlash = (value: string) => value.trim().replace(/\/+$/, "");

export const SUPABASE_URL = trimTrailingSlash(env.VITE_SUPABASE_URL || FALLBACK_SUPABASE_URL);

export const SUPABASE_ANON_KEY =
  env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || FALLBACK_SUPABASE_ANON_KEY;

export const SUPABASE_PROJECT_ID = env.VITE_SUPABASE_PROJECT_ID || "";

export const isLocalSupabase = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(SUPABASE_URL);

export const edgeFunctionUrl = (name: string, query?: Record<string, string | number | boolean | undefined>) => {
  const url = new URL(`${SUPABASE_URL}/functions/v1/${name}`);
  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") return;
      url.searchParams.set(key, String(value));
    });
  }
  return url.toString();
};

export const edgeAuthHeaders = (extra?: Record<string, string>) => ({
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  ...(extra || {}),
});
