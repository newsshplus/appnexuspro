// ============================================
// catalog-ai: PIM + SEO com IA
// Actions: list | generate | preview | bulk-update
// ============================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function getMagentoAuth(cfg: any) {
  const url = cfg.magento_url.trim().replace(/\/+$/, "") + "/rest";
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  if (cfg.magento_access_token) {
    headers["Authorization"] = `Bearer ${cfg.magento_access_token}`;
    return { url, headers, mode: "integration_token" };
  }
  if (cfg.magento_consumer_key && cfg.magento_consumer_secret && cfg.magento_access_token_secret) {
    const credentials = `${cfg.magento_consumer_key}:${cfg.magento_consumer_secret}`;
    headers["Authorization"] = `Bearer ${btoa(credentials)}`;
    return { url, headers, mode: "oauth1" };
  }
  if (cfg.magento_username && cfg.magento_password) {
    const tokenResp = await fetch(`${url}/V1/integration/admin/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
    });
    if (!tokenResp.ok) throw new Error(`Falha na autenticação admin: ${await tokenResp.text()}`);
    const token = await tokenResp.json();
    headers["Authorization"] = `Bearer ${token}`;
    return { url, headers, mode: "admin_token" };
  }
  throw new Error("Nenhuma credencial Magento válida");
}

async function getAdminHeaders(cfg: any): Promise<Record<string, string> | null> {
  if (!cfg.magento_username || !cfg.magento_password) return null;
  const base = cfg.magento_url.trim().replace(/\/+$/, "") + "/rest";
  const resp = await fetch(`${base}/V1/integration/admin/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
  });
  if (!resp.ok) return null;
  const token = await resp.json();
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

// Faz a requisição e, em caso de 401/403, tenta novamente com token de admin
function makeFetcher(cfg: any, headers: Record<string, string>) {
  let adminHeaders: Record<string, string> | null = null;
  let adminTried = false;
  return async function magentoFetch(input: string, init: RequestInit = {}): Promise<Response> {
    let resp = await fetch(input, { ...init, headers: adminHeaders || headers });
    if ((resp.status === 401 || resp.status === 403) && !adminHeaders) {
      if (!adminTried) {
        adminTried = true;
        adminHeaders = await getAdminHeaders(cfg);
      }
      if (adminHeaders) {
        resp = await fetch(input, { ...init, headers: adminHeaders });
      }
    }
    return resp;
  };
}

async function getAiConfig(supabase: any) {
  const { data: settings } = await supabase
    .from("system_settings")
    .select("key, value")
    .in("key", ["ai_model", "groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key"]);
  const s: Record<string, string> = {};
  settings?.forEach((r: any) => { s[r.key] = r.value; });
  const model = s.ai_model || "groq/compound-mini";
  if (model.startsWith("groq/") && s.groq_api_key) {
    return { model: model.replace("groq/", ""), apiUrl: "https://api.groq.com/openai/v1/chat/completions", apiKey: s.groq_api_key };
  }
  if (model.startsWith("grok/") && s.grok_api_key) {
    return { model: model.replace("grok/", ""), apiUrl: "https://api.x.ai/v1/chat/completions", apiKey: s.grok_api_key };
  }
  const { data: lovKey } = await supabase.from("system_settings").select("value").eq("key", "lovable_api_key").maybeSingle();
  return { model, apiUrl: "https://ai.gateway.lovable.dev/v1/chat/completions", apiKey: lovKey?.value || Deno.env.get("LOVABLE_API_KEY") || "" };
}

async function generateAI(api: any, product: any): Promise<{ seo_score: number; seo_diagnosis: string; name: string; description: string; short_description: string; meta_title: string; meta_description: string; }> {
  const prompt = `Você é um Arquiteto Sênior de SEO e Especialista em E-commerce. Sua missão é diagnosticar e otimizar o produto abaixo para máxima conversão e rankeamento no Google.

PRODUTO ATUAL:
- Nome (Título): ${product.name}
- Descrição atual: ${product.description || "(vazia)"}
- Descrição curta atual: ${product.short_description || "(vazia)"}
- Meta Title: ${product.meta_title || "(vazio)"}
- Meta Description: ${product.meta_description || "(vazia)"}

REQUISITOS OBRIGATÓRIOS:
1. seo_score: Nota de 0 a 100 avaliando o SEO do texto original (0 se vazio ou ruim).
2. seo_diagnosis: Diagnóstico de 2-3 frases sobre o texto original e o que foi melhorado.
3. name: Título REESCRITO, atraente, com palavras-chave de busca. Máx. 100 caracteres.
4. description: Descrição HTML completa com tags <h1>, <p>, <ul>, <li>, <strong>. Inclua 3-5 benefícios, especificações técnicas e palavras-chave de conversão. Min. 400 caracteres.
5. short_description: Resumo focado em conversão, estritamente em HTML com tags <ul> e <li> (bullets). NUNCA use texto corrido nesta seção, apenas bullets diretos.
6. meta_title: Máx. 60 caracteres, focado em SEO.
7. meta_description: Máx. 160 caracteres, com call-to-action.
8. REGRA ESTRITA: Você NÃO DEVE alterar ou sugerir mudanças para o SKU ou URL. Apenas otimize os textos.

Responda APENAS em JSON válido com as seguintes chaves exatas:
{"seo_score":0,"seo_diagnosis":"","name":"","description":"","short_description":"","meta_title":"","meta_description":""}`;

  const resp = await fetch(api.apiUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${api.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: api.model,
      messages: [
        { role: "system", content: "Você é um Arquiteto Sênior de SEO. Sempre responda em JSON válido." },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
    }),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`AI error: ${resp.status} - ${err.substring(0, 200)}`);
  }

  const data = await resp.json();
  const content = data.choices?.[0]?.message?.content || "{}";
  return JSON.parse(content);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const qs = new URL(req.url).searchParams;
    const action = body.action ?? qs.get("action");
    const pageSize = Number(body.pageSize ?? qs.get("pageSize") ?? 20);
    const currentPage = Number(body.currentPage ?? qs.get("currentPage") ?? 1);
    const sku = body.sku ?? qs.get("sku") ?? undefined;
    const products = body.products;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: settings } = await supabase
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "magento_url",
        "magento_username",
        "magento_password",
        "magento_access_token",
        "magento_consumer_key",
        "magento_consumer_secret",
        "magento_access_token_secret",
      ]);
    const cfg: Record<string, string> = {};
    settings?.forEach((s: any) => { cfg[s.key] = s.value; });
    if (!cfg.magento_url) throw new Error("Magento URL não configurada");

    const { url, headers } = await getMagentoAuth(cfg);
    const magentoFetch = makeFetcher(cfg, headers);
    const ai = await getAiConfig(supabase);

    // ─── LIST ───
    if (action === "list") {
      const listUrl = `${url}/V1/products?searchCriteria[pageSize]=${pageSize}&searchCriteria[currentPage]=${currentPage}`;
      const resp = await magentoFetch(listUrl);
      if (!resp.ok) throw new Error(`Magento products ${resp.status}: ${await resp.text()}`);
      const data = await resp.json();

      const items = (data.items || []).map((p: any) => {
        const ca: Record<string, string> = {};
        (p.custom_attributes || []).forEach((a: any) => { ca[a.attribute_code] = a.value; });
        return {
          sku: p.sku,
          name: p.name,
          price: p.price,
          status: p.status === 1 ? "Enabled" : "Disabled",
          image: p.media_gallery_entries?.[0]?.file || null,
          url_key: ca.url_key || "",
          meta_title: ca.meta_title || "",
          meta_description: ca.meta_description || "",
          description: ca.description || "",
          short_description: ca.short_description || "",
        };
      });

      return new Response(JSON.stringify({
        success: true,
        items,
        total: data.total_count || items.length,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ─── PREVIEW (gerar IA para 1 produto) ───
    if (action === "preview" && sku) {
      const resp = await magentoFetch(`${url}/V1/products/${encodeURIComponent(sku)}`);
      if (!resp.ok) {
        const detail = await resp.text().catch(() => "");
        if (resp.status === 401 || resp.status === 403) {
          throw new Error(
            "Sem permissão no Magento para ler produtos (Magento_Catalog::products). Configure usuário/senha de admin ou libere o recurso no token de integração.",
          );
        }
        throw new Error(`Magento product ${resp.status}: ${detail.substring(0, 200)}`);
      }
      const p = await resp.json();
      const ca: Record<string, string> = {};
      (p.custom_attributes || []).forEach((a: any) => { ca[a.attribute_code] = a.value; });
      const original = {
        name: p.name,
        description: ca.description || "",
        short_description: ca.short_description || "",
        meta_title: ca.meta_title || "",
        meta_description: ca.meta_description || "",
      };
      const generated = await generateAI(ai, original);
      return new Response(JSON.stringify({ success: true, original, generated }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── BULK UPDATE ───
    if (action === "bulk-update" && Array.isArray(products)) {
      const results: any[] = [];
      for (const item of products) {
        const { sku, generated } = item;
        if (!sku || !generated) {
          results.push({ sku, success: false, error: "Dados inválidos" });
          continue;
        }
        try {
          const payload = {
            product: {
              sku: sku,
              name: generated.name,
              custom_attributes: [
                { attribute_code: "description", value: generated.description },
                { attribute_code: "short_description", value: generated.short_description },
                { attribute_code: "meta_title", value: generated.meta_title },
                { attribute_code: "meta_description", value: generated.meta_description }
              ],
            },
          };
          const putResp = await magentoFetch(`${url}/V1/products/${encodeURIComponent(sku)}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          });
          if (!putResp.ok) {
            results.push({ sku, success: false, error: `HTTP ${putResp.status}` });
          } else {
            results.push({ sku, success: true });
          }
        } catch (e: any) {
          results.push({ sku, success: false, error: e?.message });
        }
      }

      const ok = results.filter(r => r.success).length;
      return new Response(JSON.stringify({ success: true, total: products.length, ok, results }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error("Action não suportada");
  } catch (err: any) {
    console.error("[catalog-ai]", err);
    return new Response(JSON.stringify({ success: false, error: err?.message || String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
