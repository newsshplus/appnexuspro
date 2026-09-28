import { supabase } from "@/integrations/supabase/client";
import { SUPABASE_ANON_KEY, SUPABASE_URL, edgeFunctionUrl } from "@/integrations/supabase/config";

export class EdgeFunctionError extends Error {
  readonly functionName: string;
  readonly status: number;
  readonly body: string | null;

  constructor(functionName: string, message: string, status = 0, body: string | null = null) {
    super(message);
    this.name = "EdgeFunctionError";
    this.functionName = functionName;
    this.status = status;
    this.body = body;
  }
}

const BOOT_ERROR_MARKER = "could not find an appropriate entrypoint";

const isMissingDeployment = (status: number, body: string) =>
  body.includes(BOOT_ERROR_MARKER) ||
  body.includes("InvalidWorkerCreation") ||
  (status === 404 && !body.includes("{"));

const deploymentHint = (fn: string) =>
  `A Edge Function "${fn}" não está implantada em ${SUPABASE_URL}. ` +
  `Execute o deploy no servidor self-hosted: bash scripts/deploy-edge-functions.sh`;

const describe = (fn: string, status: number, body: string) => {
  if (isMissingDeployment(status, body)) return deploymentHint(fn);
  if (status === 401 || status === 403) {
    return `Sem permissão para chamar "${fn}" (HTTP ${status}). Verifique a anon key / JWT da instância self-hosted.`;
  }
  if (status === 546) return `A Edge Function "${fn}" excedeu o tempo limite (HTTP 546).`;
  return `A Edge Function "${fn}" respondeu HTTP ${status}${body ? `: ${body.slice(0, 200)}` : ""}`;
};

/**
 * Invoca uma Edge Function tolerante a respostas não-JSON.
 *
 * `supabase.functions.invoke` chama `response.json()` sem validar o
 * content-type, então qualquer HTML (index.html da SPA, página de erro do
 * Kong/nginx) estoura com "Unexpected token '<'". Aqui a resposta é lida como
 * texto primeiro e só é convertida quando realmente é JSON.
 */
export async function invokeEdge<T = any>(
  fn: string,
  options: { body?: unknown; method?: string; headers?: Record<string, string> } = {}
): Promise<T> {
  const { body, method = "POST", headers } = options;

  const accessToken = (await supabase.auth.getSession()).data.session?.access_token;

  let response: Response;
  try {
    response = await fetch(edgeFunctionUrl(fn), {
      method,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken || SUPABASE_ANON_KEY}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(headers || {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (cause) {
    throw new EdgeFunctionError(fn, `Falha de rede ao chamar "${fn}": ${(cause as Error).message}`);
  }

  const raw = await response.text().catch(() => "");
  const contentType = response.headers.get("content-type") || "";

  if (!response.ok) {
    throw new EdgeFunctionError(fn, describe(fn, response.status, raw), response.status, raw);
  }

  const looksJson = contentType.includes("application/json") || /^[[{"]/.test(raw.trim());

  if (!looksJson) {
    if (isMissingDeployment(response.status, raw)) {
      throw new EdgeFunctionError(fn, deploymentHint(fn), response.status, raw);
    }
    throw new EdgeFunctionError(
      fn,
      `Resposta não-JSON da Edge Function "${fn}" (${response.status}, ${contentType || "sem content-type"}): ${raw.slice(0, 200).trim()}`,
      response.status,
      raw
    );
  }

  if (!raw.trim()) return {} as T;

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new EdgeFunctionError(fn, `JSON inválido retornado por "${fn}".`, response.status, raw);
  }
}

/**
 * Invocação para Edge Functions que respondem em streaming (SSE/chunks de texto).
 * Mantém o `Response` para o consumidor ler o `body.getReader()`, mas resolve a
 * URL, o token e a leitura de erro do mesmo jeito que `invokeEdge`.
 */
export async function streamEdge(
  fn: string,
  options: { body?: unknown; method?: string; headers?: Record<string, string> } = {}
): Promise<Response> {
  const { body, method = "POST", headers } = options;
  const accessToken = (await supabase.auth.getSession()).data.session?.access_token;

  let response: Response;
  try {
    response = await fetch(edgeFunctionUrl(fn), {
      method,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken || SUPABASE_ANON_KEY}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(headers || {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (cause) {
    throw new EdgeFunctionError(fn, `Falha de rede ao chamar "${fn}": ${(cause as Error).message}`);
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    throw new EdgeFunctionError(fn, describe(fn, response.status, raw), response.status, raw);
  }

  if (!response.body) {
    throw new EdgeFunctionError(fn, `A Edge Function "${fn}" não retornou stream.`);
  }

  return response;
}

/** invokeEdge + toast de erro, para o fluxo padrão de "botão que chama Edge Function". */
export async function invokeEdgeWithToast<T = any>(
  fn: string,
  options: { body?: unknown; method?: string; headers?: Record<string, string> } = {},
  messages: { title: string; onError?: (message: string) => void } = { title: "Erro" }
): Promise<T | null> {
  try {
    return await invokeEdge<T>(fn, options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    messages.onError?.(message);
    return null;
  }
}
