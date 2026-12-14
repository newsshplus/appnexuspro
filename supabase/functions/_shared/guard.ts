// Porta de entrada única das Edge Functions: CORS por origem + autenticação obrigatória.
//
//   serve(withAuth("user", async (req) => { ... }))
//
// Políticas:
//   "user"   -> JWT de usuário logado (auth.getUser) OU a service role (chamadas do pg_cron/servidor)
//   "admin"  -> JWT de usuário com papel admin OU a service role
//   "public" -> sem JWT (webhooks e bootstrap); a própria função valida segredo/estado
//
// Chave de emergência: AUTH_ENFORCE=false desliga a exigência de login (mantém o CORS). Use só para
// restabelecer o serviço enquanto investiga; o padrão é exigir autenticação.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { pickOrigin } from "./cors.ts";

export type Policy = "user" | "admin" | "public";

const ENFORCE = (Deno.env.get("AUTH_ENFORCE") ?? "true").toLowerCase() !== "false";
if (!ENFORCE) console.warn("[guard] AUTH_ENFORCE=false: autenticação das Edge Functions DESLIGADA.");

const encoder = new TextEncoder();
function safeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a), y = encoder.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const jsonError = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });

async function authenticate(req: Request, policy: Exclude<Policy, "public">): Promise<Response | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return jsonError(401, "Não autenticado. Entre novamente.");

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (serviceKey && safeEqual(token, serviceKey)) return null; // chamada interna (cron/servidor)

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return jsonError(401, "Sessão inválida ou expirada. Entre novamente.");

  if (policy === "admin") {
    const { data: row } = await sb.from("user_roles").select("user_id").eq("user_id", data.user.id).eq("role", "admin").maybeSingle();
    if (!row) return jsonError(403, "Apenas administradores podem executar esta ação.");
  }
  return null;
}

export function withAuth(policy: Policy, handler: (req: Request) => Response | Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const origin = pickOrigin(req);
    const withCors = (res: Response): Response => {
      const out = new Response(res.body, res);
      out.headers.set("Access-Control-Allow-Origin", origin);
      out.headers.append("Vary", "Origin");
      return out;
    };

    if (req.method === "OPTIONS") {
      return withCors(new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Headers": "authorization, api_access_token, x-client-info, apikey, content-type, x-health-check, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
          "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
        },
      }));
    }

    if (policy !== "public" && ENFORCE) {
      const denied = await authenticate(req, policy);
      if (denied) return withCors(denied);
    }

    // Sonda do Diagnóstico: confirma que a função está implantada e que a autenticação passa, SEM executar a rotina
    // (antes a sonda disparava sincronizações reais e estourava o tempo / erro 500).
    if (req.headers.get("x-health-check") === "1") {
      return withCors(new Response(JSON.stringify({ ok: true, ping: true }), { headers: { "Content-Type": "application/json" } }));
    }

    try {
      return withCors(await handler(req));
    } catch (e) {
      console.error("[guard] erro não tratado:", e);
      return withCors(jsonError(500, e instanceof Error ? e.message : "Erro interno"));
    }
  };
}
