import { withAuth } from "../_shared/guard.ts";
// Configuração do aplicativo do cliente (Atendimento › App do cliente).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { APP_BUCKET, APP_KEY, appConfig } from "../_shared/app-store.ts";
import { saveJson } from "../_shared/setting-lock.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("admin", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { action, config: c } = await req.json().catch(() => ({} as any));
  if (action === "save") {
    const whatsapp = String(c?.whatsapp || "").replace(/\D/g, "");
    if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 13)) return json({ error: "Informe o WhatsApp com DDD." }, 400);
    await saveJson(sb, APP_KEY, { enabled: c?.enabled === true, name: String(c?.name || "").trim().slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(c?.color || "") ? c.color : "", whatsapp: whatsapp.length <= 11 && whatsapp ? `55${whatsapp}` : whatsapp, highlight: String(c?.highlight || "").trim().slice(0, 140) });
  }
  const { data } = await sb.storage.from(APP_BUCKET).list("customers", { limit: 1000 });
  return json({ config: await appConfig(sb), customers: (data || []).length });
}));
