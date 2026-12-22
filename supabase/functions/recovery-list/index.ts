import { withAuth } from "../_shared/guard.ts";
// Clientes para recuperar de quem está logado. Só leitura; não envia nada.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { recoveryFor } from "../_shared/recovery-mine.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // O dono da lista sai da sessão, nunca do corpo da requisição.
  const { data } = await sb.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim());
  if (!data?.user) return json({ error: "Entre com o seu usuário para ver a lista." }, 401);
  try {
    const r = await recoveryFor(sb, data.user.id);
    return r ? json(r) : json({ error: "Seu usuário ainda não está vinculado a um vendedor. Peça ao administrador." }, 403);
  } catch (e) { console.error("recovery-list", (e as any)?.message || e); return json({ error: "Não foi possível calcular a lista agora." }, 500); }
}));
