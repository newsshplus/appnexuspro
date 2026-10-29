import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// ============================================
// magento-auth: valida credenciais Magento
// Suporta 3 modos: Integration Token, OAuth 1.0a, Admin User/Pass
// ============================================
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface MagentoConfig {
  magento_url?: string;
  magento_username?: string;
  magento_password?: string;
  magento_access_token?: string;
  magento_consumer_key?: string;
  magento_consumer_secret?: string;
  magento_access_token_secret?: string;
}

async function buildAuthHeaders(cfg: MagentoConfig) {
  const url = cfg.magento_url!.trim().replace(/\/+$/, "") + "/rest";
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  // MODO 1: Integration Token (mais seguro - recomendado)
  if (cfg.magento_access_token) {
    headers["Authorization"] = `Bearer ${cfg.magento_access_token}`;
    return { url, headers, mode: "integration_token" };
  }

  // MODO 2: OAuth 1.0a (Consumer Key/Secret + Access Token/Secret)
  if (
    cfg.magento_consumer_key &&
    cfg.magento_consumer_secret &&
    cfg.magento_access_token_secret
  ) {
    // Para Magento 2.x, a autenticação pode ser via header Bearer
    // que combina consumer_key:consumer_secret ou access_token:access_token_secret
    const credentials = `${cfg.magento_consumer_key}:${cfg.magento_consumer_secret}`;
    const base64 = btoa(credentials);
    headers["Authorization"] = `Bearer ${base64}`;
    return { url, headers, mode: "oauth1" };
  }

  // MODO 3: Admin User/Password (fallback)
  if (cfg.magento_username && cfg.magento_password) {
    const tokenResp = await fetch(`${url}/V1/integration/admin/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: cfg.magento_username,
        password: cfg.magento_password,
      }),
    });
    if (!tokenResp.ok) {
      const err = await tokenResp.text();
      throw new Error(`Falha na autenticação admin: ${err}`);
    }
    const token = await tokenResp.json();
    headers["Authorization"] = `Bearer ${token}`;
    return { url, headers, mode: "admin_token" };
  }

  throw new Error("Nenhuma credencial válida configurada");
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const cfg: MagentoConfig = body.config || body;

    if (!cfg.magento_url) {
      throw new Error("magento_url é obrigatório");
    }

    const { url, headers, mode } = await buildAuthHeaders(cfg);

    // Testar conexão buscando lista de orders (apenas 1)
    const testUrl = `${url}/V1/orders?searchCriteria[pageSize]=1`;
    const resp = await fetch(testUrl, { headers });

    if (!resp.ok) {
      const err = await resp.text();
      return new Response(
        JSON.stringify({
          success: false,
          error: `HTTP ${resp.status}: ${err.substring(0, 300)}`,
          mode,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const data = await resp.json();
    return new Response(
      JSON.stringify({
        success: true,
        mode,
        url: cfg.magento_url,
        message: `Conexão validada via ${mode}`,
        sample: {
          total_orders: data.total_count || 0,
        },
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || String(err),
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
}));
