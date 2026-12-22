import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Link temporário (1 h) para o vendedor ver a foto, ouvir o áudio ou abrir o documento que o cliente enviou.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getRequestUser } from "../_shared/auth.ts";
import { MEDIA_BUCKET, storagePath } from "../_shared/whatsapp-media.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await getRequestUser(req);
    if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);
    const { message_id } = await req.json();
    if (!message_id) return json({ error: "message_id é obrigatório" }, 400);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: msg } = await sb.from("whatsapp_messages").select("inbox_id, media_url").eq("id", message_id).maybeSingle();
    if (!msg) return json({ error: "Mensagem não encontrada" }, 404);
    // Mesma regra da caixa de entrada: administrador ou quem tem leitura nesta caixa.
    const { data: adminRow } = await sb.from("user_roles").select("user_id").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    if (!adminRow) {
      const { data: perm } = await sb.from("whatsapp_inbox_permissions").select("can_read").eq("inbox_id", msg.inbox_id).eq("user_id", user.id).maybeSingle();
      if (!perm?.can_read) return json({ error: "Sem permissão nesta caixa" }, 403);
    }
    const path = storagePath(msg.media_url);
    if (!path) return json({ error: "Arquivo não guardado" }, 404);
    const { data, error } = await sb.storage.from(MEDIA_BUCKET).createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return json({ error: "Arquivo indisponível" }, 404);
    // O endereço interno do servidor não abre no navegador: devolve só o caminho, a tela completa com o endereço público.
    const u = new URL(data.signedUrl);
    return json({ ok: true, path: u.pathname + u.search });
  } catch (e) {
    console.error("[whatsapp-media]", e);
    return json({ error: "Não foi possível abrir o arquivo." }, 500);
  }
}));
