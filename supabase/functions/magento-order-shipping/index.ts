import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Busca no Magento o ENVIO e o endereço de entrega de pedidos pela referência (increment_id) e grava em magento_orders.
// Serve para identificar a plataforma real (Mercado Livre, Magalu, Amazon…) e conferir a entrega com a NF.
// Body: { refs: string[] }  (até 40 por chamada)  →  { results: [{ ref, found, envio, plataforma, cidade, uf }] }
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Espelho de magento_platform (SQL) e magentoPlatformOf (front).
function platformOf(desc: string, method: string, pay: string, source: string): string {
  const t = `${desc} ${method} ${pay} ${source}`.toLowerCase();
  if (/mercado ?livre|mercadolivre/.test(t)) return "Mercado Livre";
  if (/amazon/.test(t)) return "Amazon";
  if (/magalu|magazine/.test(t)) return "Magazine Luiza";
  if (/shopee/.test(t)) return "Shopee";
  if (/americanas|b2w/.test(t)) return "B2W";
  if (/tiktok/.test(t)) return "TikTok Shop";
  return source && source !== "Site" ? source : "Site";
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { refs } = await req.json().catch(() => ({ refs: [] }));
    const list: string[] = [...new Set((Array.isArray(refs) ? refs : []).map((r: unknown) => String(r ?? "").trim()).filter(Boolean))].slice(0, 40);
    if (list.length === 0) return json({ results: [] });

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: settings } = await sb.from("system_settings").select("key, value").in("key", ["magento_url", "magento_username", "magento_password", "magento_access_token"]);
    const cfg: Record<string, string> = {};
    (settings || []).forEach((s: any) => { cfg[s.key] = s.value; });
    applyEnvSecrets(cfg);
    if (!cfg.magento_url) return json({ error: "URL do Magento não configurada." }, 400);
    let base = cfg.magento_url.trim().replace(/\/+$/, "");
    if (!/\/rest$/i.test(base)) base = `${base}/rest`;

    const adminToken = async (): Promise<string | null> => {
      if (!cfg.magento_username || !cfg.magento_password) return null;
      const r = await fetch(`${base}/V1/integration/admin/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }) });
      return r.ok ? String(await r.json()).trim() : null;
    };
    let token = cfg.magento_access_token ? String(cfg.magento_access_token).trim().replace(/^"+|"+$/g, "") : (await adminToken()) || "";
    if (!token) return json({ error: "Sem credencial do Magento." }, 400);
    let triedAdmin = !cfg.magento_access_token;

    const fetchOrder = async (ref: string): Promise<any | null> => {
      const q = `${base}/V1/orders?searchCriteria[filterGroups][0][filters][0][field]=increment_id&searchCriteria[filterGroups][0][filters][0][value]=${encodeURIComponent(ref)}&searchCriteria[pageSize]=1`;
      let r = await fetch(q, { headers: { Authorization: `Bearer ${token}` } });
      if ((r.status === 401 || r.status === 403) && !triedAdmin) {
        triedAdmin = true;
        const t = await adminToken();
        if (t) { token = t; r = await fetch(q, { headers: { Authorization: `Bearer ${token}` } }); }
      }
      if (!r.ok) throw new Error(`Magento HTTP ${r.status}`);
      const d = await r.json();
      return d?.items?.[0] || null;
    };

    const results: any[] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < list.length) {
        const ref = list[cursor++];
        try {
          const order = await fetchOrder(ref);
          if (!order) { results.push({ ref, found: false }); continue; }
          const shipping = order.extension_attributes?.shipping_assignments?.[0]?.shipping;
          const addr = shipping?.address || {};
          const ship = {
            shipping_method: shipping?.method || null,
            shipping_description: order.shipping_description || null,
            ship_name: `${addr.firstname || ""} ${addr.lastname || ""}`.trim() || null,
            ship_street: Array.isArray(addr.street) ? addr.street.join(", ") : (addr.street || null),
            ship_city: addr.city || null,
            ship_state: addr.region_code || addr.region || null,
            ship_postcode: addr.postcode || null,
            ship_phone: addr.telephone || null,
          };
          const payment = order.payment?.method || "N/A";
          const sourceRaw = order.extension_attributes?.amazon_order_id ? "Amazon" : order.extension_attributes?.ml_order_id ? "Mercado Livre" : order.extension_attributes?.magalu_order_id ? "Magazine Luiza" : "Site";
          const baseRow = {
            magento_order_id: String(order.entity_id), increment_id: order.increment_id,
            customer_id: String(order.customer_id || ""), customer_name: `${order.customer_firstname || "Visitante"} ${order.customer_lastname || ""}`.trim(),
            customer_email: order.customer_email, total_amount: order.base_grand_total, status: order.status, order_date: order.created_at,
            payment_method: payment, source_platform: sourceRaw,
          };
          let up = await sb.from("magento_orders").upsert({ ...baseRow, ...ship }, { onConflict: "magento_order_id" });
          if (up.error && /shipping_|ship_|column/i.test(up.error.message || "")) up = await sb.from("magento_orders").upsert(baseRow, { onConflict: "magento_order_id" });
          results.push({
            ref, found: true, envio: ship.shipping_description || ship.shipping_method,
            plataforma: platformOf(ship.shipping_description || "", ship.shipping_method || "", payment, sourceRaw),
            cidade: ship.ship_city, uf: ship.ship_state, gravado: !up.error,
          });
        } catch (e) {
          results.push({ ref, found: false, error: e instanceof Error ? e.message : String(e) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, list.length) }, worker));
    return json({ results });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
