import { withAuth } from "../_shared/guard.ts";
// Clientes para recuperar de quem está logado. Só leitura; não envia nada.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { readStock } from "../_shared/back-stock.ts";
import { cartDeadlines } from "../_shared/cart-pass.ts";
import { coverDay, coverDone } from "../_shared/cover-day.ts";
import { recoveryFor } from "../_shared/recovery-mine.ts";
import { markSeen } from "../_shared/rotation.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // O dono da lista sai da sessão, nunca do corpo da requisição.
  const { data } = await sb.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim());
  if (!data?.user) return json({ error: "Entre com o seu usuário para ver a lista." }, 401);
  const body = await req.json().catch(() => ({}));
  await markSeen(sb, data.user.id);
  if (body?.action === "deadlines") {
    try { const { data: boss } = await sb.from("user_roles").select("user_id").eq("user_id", data.user.id).eq("role", "admin").limit(1); const [deadlines, stock] = await Promise.all([cartDeadlines(sb, boss?.length ? null : data.user.id), readStock(sb).catch(() => null)]); return json({ deadlines, back: stock?.back || {} }); }
    catch (e) { console.error("recovery-list prazos", (e as any)?.message || e); return json({ error: "Não foi possível ler os prazos agora." }, 500); }
  }
  if (body?.action === "cover" || body?.action === "cover_done") {
    try {
      if (body.action === "cover") return json({ cover: await coverDay(sb, data.user.id) });
      return await coverDone(sb, data.user.id, String(body.task || "")) ? json({ ok: true }) : json({ error: "Este retorno já foi concluído ou a cobertura terminou." }, 409);
    } catch (e) { console.error("recovery-list cobertura", (e as any)?.message || e); return json({ error: "Não foi possível ler a cobertura agora." }, 500); }
  }
  try {
    const r = await recoveryFor(sb, data.user.id);
    return r ? json(r) : json({ error: "Seu usuário ainda não está vinculado a um vendedor. Peça ao administrador." }, 403);
  } catch (e) { console.error("recovery-list", (e as any)?.message || e); return json({ error: "Não foi possível calcular a lista agora." }, 500); }
}));
