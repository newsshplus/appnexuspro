import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/** Valida o token do usuário logado. Retorna o usuário ou null (a função decide responder 401). */
export async function getRequestUser(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data } = await sb.auth.getUser(token);
  return data?.user ?? null;
}

/** Chamadas ao Magento: alguns WAFs bloqueiam clientes sem User-Agent de navegador. */
export const MAGENTO_USER_AGENT = "Mozilla/5.0 (compatible; NexusIntegration/1.0)";
export function withUserAgent(): void {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input: any, init: any = {}) => {
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has("User-Agent")) headers.set("User-Agent", MAGENTO_USER_AGENT);
    // Uma chamada lenta do Magento não pode segurar a função inteira até estourar o limite do servidor.
    const signal = init?.signal ?? AbortSignal.timeout(15000);
    return original(input, { ...init, headers, signal });
  };
}
