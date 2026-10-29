import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
/* global Deno */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Helper to extract custom attributes safely
const extractAttr = (attrs: any[], code: string) => attrs?.find((a: any) => a.attribute_code === code)?.value || "";

// Chunk array helper
const chunkArray = (arr: any[], size: number) => 
  Array.from({ length: Math.ceil(arr.length / size) }, (v, i) => arr.slice(i * size, i * size + size));

Deno.serve(withAuth("user", async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { action } = body;

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: settings } = await supabase.from("system_settings").select("key,value");
    const groqKey = settings?.find((s: any) => s.key === "groq_api_key")?.value;
    let magentoUrl = (settings?.find((s: any) => s.key === "magento_url")?.value || "").trim();
    const magentoToken = settings?.find((s: any) => s.key === "magento_access_token")?.value;
    const adminUser = settings?.find((s: any) => s.key === "magento_username")?.value;
    const adminPass = settings?.find((s: any) => s.key === "magento_password")?.value;

    // Normaliza: remove barras finais e um "/rest" já incluído (o código adiciona /rest/V1).
    magentoUrl = magentoUrl.replace(/\/+$/, "").replace(/\/rest$/, "");

    if (!magentoUrl || (!magentoToken && !(adminUser && adminPass))) {
      throw new Error("Credenciais do Magento não estão configuradas (URL e token ou usuário/senha admin).");
    }

    const mHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (magentoToken) mHeaders["Authorization"] = `Bearer ${magentoToken}`;
    let adminTried = false;
    const switchToAdmin = async () => {
      if (adminTried || !adminUser || !adminPass) return false;
      adminTried = true;
      const r = await fetch(`${magentoUrl}/rest/V1/integration/admin/token`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: adminUser, password: adminPass }),
      });
      if (!r.ok) return false;
      mHeaders["Authorization"] = `Bearer ${await r.json()}`;
      return true;
    };
    if (!magentoToken) await switchToAdmin();
    // fetch com fallback automático para token de admin em 401/403
    const mFetch = async (u: string, init: RequestInit = {}) => {
      let r = await fetch(u, { ...init, headers: mHeaders });
      if ((r.status === 401 || r.status === 403) && await switchToAdmin()) r = await fetch(u, { ...init, headers: mHeaders });
      return r;
    };

    // ACTION 1: LIST STORE VIEWS
    if (action === "list-store-views") {
      const configuredCode = settings?.find((s: any) => s.key === "magento_store_view_code")?.value?.trim();
      const fallback = [{ id: 0, code: configuredCode || "all", name: configuredCode ? `Store View: ${configuredCode}` : "Todas as lojas (all)", is_active: true, store_group_id: 0, website_id: 0 }];

      try {
        const res = await mFetch(`${magentoUrl}/rest/V1/store/storeViews`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const views = Array.isArray(data) && data.length > 0 ? data : fallback;
        return new Response(JSON.stringify(views), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (e) {
        console.error("storeViews indisponivel, usando fallback:", e);
        return new Response(JSON.stringify(fallback), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // ACTION 2: UPDATE PRODUCT SEO
    if (action === "update-product-seo") {
      const { productId, storeViewCode, name, short_description, description, meta_description, weight, dimensions } = body;
      if (!productId || !storeViewCode) throw new Error("Faltam parâmetros productId ou storeViewCode");

      const custom_attributes = [
        { attribute_code: "short_description", value: short_description || "" },
        { attribute_code: "description", value: description || "" },
        { attribute_code: "meta_description", value: meta_description || "" }
      ];

      if (dimensions) {
        const compMatch = String(dimensions).match(/Comp:\s*([\d.,]+)/i);
        const largMatch = String(dimensions).match(/Larg:\s*([\d.,]+)/i);
        const altMatch = String(dimensions).match(/Alt:\s*([\d.,]+)/i);
        
        if (compMatch && compMatch[1]) custom_attributes.push({ attribute_code: "ts_dimensions_length", value: compMatch[1] });
        if (largMatch && largMatch[1]) custom_attributes.push({ attribute_code: "ts_dimensions_width", value: largMatch[1] });
        if (altMatch && altMatch[1]) custom_attributes.push({ attribute_code: "ts_dimensions_height", value: altMatch[1] });
      }

      const payload = {
        product: {
          name: name,
          weight: weight ? Number(weight) : undefined,
          custom_attributes: custom_attributes
        }
      };

      const res = await mFetch(`${magentoUrl}/rest/${storeViewCode}/V1/products/${encodeURIComponent(productId)}`, {
        method: "PUT",
        headers: mHeaders,
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Falha ao atualizar no Magento: ${errText}`);
      }

      const data = await res.json();
      return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ACTION 3: AUDIT RANDOM OR BY SKU
    if (action === "random-audit" || action === "sku-audit") {
      let items: any[] = [];
      const failures: string[] = [];

      if (action === "random-audit") {
        // Random page between 1 and 20, pageSize 25
        const page = Math.floor(Math.random() * 20) + 1;
        const res = await mFetch(`${magentoUrl}/rest/V1/products?searchCriteria[pageSize]=25&searchCriteria[currentPage]=${page}`);
        if (res.ok) {
          const data = await res.json();
          items = data.items || [];
        }
      } else {
        // Specific SKUs (até 25 por lote) — busca direta por SKU (não depende de filterGroups)
        const skus = (body.skus || []).slice(0, 25).map((s: string) => String(s).trim()).filter(Boolean);
        if (skus.length === 0) throw new Error("Nenhum SKU válido fornecido");

        const results = await Promise.all(skus.map(async (sku: string) => {
          const res = await mFetch(`${magentoUrl}/rest/V1/products/${encodeURIComponent(sku)}`);
          if (!res.ok) {
            const t = await res.text();
            console.error(`[seo] SKU ${sku} -> HTTP ${res.status}: ${t.slice(0, 150)}`);
            failures.push(`${sku}: ${res.status === 404 ? "não encontrado no Magento" : res.status === 401 || res.status === 403 ? "sem permissão (token)" : "HTTP " + res.status}`);
            return null;
          }
          return await res.json();
        }));
        items = results.filter(Boolean);
      }

      if (items.length === 0) {
        return new Response(JSON.stringify({ products: [], failures }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const processProduct = async (p: any) => {
        const sku = p.sku;
        const name = p.name || "";
        const shortDesc = extractAttr(p.custom_attributes, "short_description");
        const desc = extractAttr(p.custom_attributes, "description");
        const metaDesc = extractAttr(p.custom_attributes, "meta_description");
        const weight = p.weight || extractAttr(p.custom_attributes, "weight") || "";
        const l = extractAttr(p.custom_attributes, "ts_dimensions_length");
        const w = extractAttr(p.custom_attributes, "ts_dimensions_width");
        const h = extractAttr(p.custom_attributes, "ts_dimensions_height");
        const dims = `Comp: ${l || '-'}, Larg: ${w || '-'}, Alt: ${h || '-'}, Peso: ${weight || '-'}`;

        let suggested = {
            suggested_name: name,
            suggested_short_description: shortDesc,
            suggested_description: desc,
            suggested_meta_description: metaDesc,
            seo_score: 50,
            seo_diagnosis: "Análise pendente / Falha na IA"
        };

        if (groqKey) {
          const prompt = `Você é um Arquiteto Sênior de SEO para E-commerce. 
Produto: SKU ${sku} - ${name}
Desc Curta: ${shortDesc}
Desc Longa: ${desc}
Meta Desc: ${metaDesc}
Medidas Correios/Físicas: ${dims}

REGRAS DE OTIMIZAÇÃO:
1. Melhore o Título (name) com foco em cauda longa e intenção de compra.
2. Melhore a Descrição Curta com bullet points em HTML (<ul><li>).
3. Melhore a Descrição Longa com tags semânticas (<p>, <h2>, <strong>).
4. Se a Descrição Longa atual NÃO mencionar claramente o peso e as medidas reais (Comp/Larg/Alt), você DEVE incluir OBRIGATORIAMENTE essas medidas na nova descrição gerada.
5. Gere uma Meta Description de até 155 caracteres focada em conversão e CTR.

Retorne APENAS um JSON válido no exato formato abaixo (sem markdown adicional, apenas JSON):
{
  "suggested_name": "novo título otimizado",
  "suggested_short_description": "nova desc curta html",
  "suggested_description": "nova desc longa html contendo as medidas caso faltem",
  "suggested_meta_description": "nova meta desc",
  "seo_score": 95,
  "seo_diagnosis": "breve diagnóstico de 1 ou 2 frases sobre o que foi feito"
}`;

          try {
            const gRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
              method: "POST",
              headers: { "Authorization": `Bearer ${groqKey}`, "Content-Type": "application/json" },
              body: JSON.stringify({
                model: "llama-3.1-8b-instant",
                messages: [{ role: "user", content: prompt }],
                response_format: { type: "json_object" },
                temperature: 0.6
              })
            });

            if (gRes.ok) {
              const gData = await gRes.json();
              const parsed = JSON.parse(gData.choices[0].message.content);
              suggested = { ...suggested, ...parsed };
            }
          } catch (e) {
            console.error("Groq error for sku", sku, e);
          }
        }

        return {
          sku,
          original: { name, short_description: shortDesc, description: desc, meta_description: metaDesc, dimensions: dims, weight },
          suggested
        };
      };

      const results = [];
      // Batch process 5 at a time to avoid rate limits / timeouts
      const chunks = chunkArray(items, 5);
      for (const chunk of chunks) {
        const chunkResults = await Promise.all(chunk.map(processProduct));
        results.push(...chunkResults);
      }

      return new Response(JSON.stringify({ products: results }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    throw new Error("Action desconhecida: " + action);

  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message, products: [] }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
}));
