// Valida o PIN do administrador no servidor e devolve um token de liberação temporário (60 min).
// O PIN nunca é lido pelo navegador: o hash (bcrypt) fica em pdv_admin_pin e a comparação ocorre no banco
// (função pdv_verify_pin, só service role), com bloqueio após 5 erros em 15 minutos.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { withAuth } from "../_shared/guard.ts";
import { getRequestUser } from "../_shared/auth.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  // Precisa ser um usuário real (a service role não tem "vendedor" para vincular o token).
  const user = await getRequestUser(req);
  if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);

  const body = await req.json().catch(() => ({}));
  const pin = typeof body?.pin === "string" ? body.pin : "";
  if (pin.length < 4 || pin.length > 64) return json({ error: "Informe o PIN do administrador." }, 400);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const context = {
    skus: Array.isArray(body?.skus) ? body.skus.slice(0, 50).map(String) : [],
    total_value: Number(body?.total_value) || null,
  };

  const { data, error } = await sb.rpc("pdv_verify_pin", { _user: user.id, _pin: pin, _context: context });
  if (error) {
    console.error("[validate-admin-pin] rpc:", error.message);
    return json({ error: "Não foi possível validar o PIN agora." }, 500);
  }

  if (data?.ok) return json({ ok: true, token: data.token, expires_at: data.expires_at });

  switch (data?.reason) {
    case "LOCKED":
      return json({ ok: false, reason: "LOCKED", error: "Muitas tentativas incorretas. Tente novamente em 15 minutos." }, 429);
    case "PIN_NOT_SET":
      return json({ ok: false, reason: "PIN_NOT_SET", error: "O PIN de liberação ainda não foi definido por um administrador." }, 412);
    default:
      return json({ ok: false, reason: "INVALID", remaining: data?.remaining ?? 0, error: `PIN incorreto. ${data?.remaining ?? 0} tentativa(s) restante(s).` }, 401);
  }
}));
