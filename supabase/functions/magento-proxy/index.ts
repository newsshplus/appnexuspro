// Proxy somente-leitura para o Magento: o navegador nunca recebe o token de integração.
// Aceita apenas GET em caminhos da lista abaixo, autenticado como usuário logado.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { withAuth } from "../_shared/guard.ts";
import { applyEnvSecrets } from "../_shared/secrets.ts";

const ALLOWED_PATHS = [/^\/V1\/orders$/, /^\/V1\/stockItems(\/[^/]+)?$/, /^\/V1\/products(\/[^/]+)?$/];
const UA = "Mozilla/5.0 (compatible; NexusIntegration/1.0)";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  const { path, query } = await req.json().catch(() => ({}));
  const clean = String(path || "").replace(/^\/rest/, "");
  if (!ALLOWED_PATHS.some((re) => re.test(clean))) return json({ error: "Caminho do Magento não permitido." }, 400);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data } = await sb.from("system_settings").select("key, value").in("key", ["magento_url", "magento_access_token"]);
  const cfg: Record<string, string> = {};
  (data || []).forEach((r: any) => { cfg[r.key] = r.value; });
  applyEnvSecrets(cfg);
  if (!cfg.magento_url || !cfg.magento_access_token) return json({ error: "Credenciais do Magento não configuradas." }, 412);

  const base = cfg.magento_url.trim().replace(/\/+$/, "").replace(/\/rest$/i, "");
  const res = await fetch(`${base}/rest${clean}?${String(query || "")}`, {
    headers: { Authorization: `Bearer ${cfg.magento_access_token}`, "Content-Type": "application/json", "User-Agent": UA },
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  if (!res.ok) return json({ error: `Magento respondeu ${res.status}`, detail: text.slice(0, 300) }, 502);
  return new Response(text, { headers: { "Content-Type": "application/json" } });
}));
