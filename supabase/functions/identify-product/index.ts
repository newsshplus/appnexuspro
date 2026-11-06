import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { ean, sku } = await req.json();
    if (!ean && !sku) throw new Error("EAN ou SKU é obrigatório");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    let feedProduct = null;
    let cached = null;

    // 1. Check cache by EAN or SKU
    if (ean) {
      const { data } = await supabase
        .from("product_info_cache")
        .select("*")
        .eq("ean", ean)
        .maybeSingle();
      cached = data;
    }

    if (cached) {
      return new Response(JSON.stringify(cached), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2. Fetch from Google Feed if EAN available
    if (ean) {
      const { data } = await supabase
        .from("google_feed_products")
        .select("*")
        .eq("gtin", ean)
        .maybeSingle();
      feedProduct = data;
    }

    // 3. Search by SKU using magento-products logic or local cache if available
    let skuInfo = "";
    if (sku) {
      // Look for the product in the product reports or cache
      const { data: magentoProduct } = await supabase
        .from("magento_product_reports")
        .select("name")
        .eq("sku", sku)
        .limit(1)
        .maybeSingle();
      
      if (magentoProduct) {
        skuInfo = `PRODUTO NO MAGENTO (SKU ${sku}): Nome: ${magentoProduct.name}`;
      } else {
        // Fallback: try to fetch from Magento API directly if possible, or just let AI handle it with context
        console.log(`SKU ${sku} not found in local reports.`);
      }
    }

    // 4. Use IA to get details
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") || "";
    const prompt = `Você é um especialista em catálogo de produtos e análise tributária.
    ${ean ? `EAN/GTIN: ${ean}` : ""}
    ${sku ? `SKU PRODUTO: ${sku}` : ""}
    ${feedProduct ? `GOOGLE FEED: Nome: ${feedProduct.title}, Marca: ${feedProduct.brand}, Descrição: ${feedProduct.description}` : ""}
    ${skuInfo}
    
    Identifique o produto real e retorne um JSON com:
    {
      "name": "Nome completo do produto",
      "brand": "Marca",
      "category": "Categoria principal",
      "description": "Descrição detalhada focada em materiais e função técnica",
      "main_materials": ["Material 1", "Material 2"],
      "ncm": "NCM provável (8 dígitos)",
      "technical_specs": {"peso": "...", "dimensoes": "..."}
    }
    
    Responda APENAS o JSON válido.`;

    const { data: settingsRows } = await supabase
      .from("system_settings")
      .select("key, value");
    const s: Record<string, string> = {};
    (settingsRows || []).forEach((r: any) => { s[r.key] = String(r.value ?? "").trim(); });

    // Modelos ativos na tabela de roteamento (Admin > Integrações)
    const routeModels = (prov: string) =>
      ["docs", "complex", "copy", "images"]
        .filter((t) => (s[`route_${t}_provider`] || "").toLowerCase().includes(prov))
        .map((t) => s[`route_${t}_model`])
        .filter(Boolean);

    const providers: { name: string; url: string; key: string; model: string }[] = [];
    if (s.ninerouter_key && s.ninerouter_url) {
      let base = s.ninerouter_url.replace(/\/+$/, "");
      if (!/\/v1$/.test(base)) base += "/v1";
      const models = [...routeModels("9router"), ...(s.ninerouter_models || "").split(",").map((m) => m.trim())]
        .filter(Boolean).map((m) => m.replace(/^9router\//, ""));
      [...new Set(models)].forEach((model) =>
        providers.push({ name: `9Router (${model})`, url: `${base}/chat/completions`, key: s.ninerouter_key, model }));
    }
    const groqKeys = [s.groq_api_key, s.groq_api_key_1, s.groq_api_key_2, s.groq_api_key_3].filter(Boolean);
    const groqModels = [...new Set([...routeModels("groq").map((m) => m.replace(/^groq\//, "")), "llama-3.3-70b-versatile"])];
    [...new Set(groqKeys)].forEach((key) => groqModels.forEach((model) =>
      providers.push({ name: `Groq (${model})`, url: "https://api.groq.com/openai/v1/chat/completions", key, model })));
    if (LOVABLE_API_KEY) providers.push({ name: "Lovable", url: "https://ai.gateway.lovable.dev/v1/chat/completions", key: LOVABLE_API_KEY, model: "google/gemini-2.5-flash" });
    if (!providers.length) throw new Error("Nenhum provedor de IA configurado. Cadastre Groq ou 9Router no painel Admin > Integrações.");

    let aiResp: Response | null = null;
    const errors: string[] = [];
    for (const p of providers) {
      try {
        const r = await fetch(p.url, {
          method: "POST",
          headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: p.model, messages: [{ role: "user", content: prompt }] }),
        });
        if (r.ok) { aiResp = r; break; }
        errors.push(`${p.name} ${r.status}: ${(await r.text()).slice(0, 200)}`);
      } catch (e: any) {
        errors.push(`${p.name}: ${e.message}`);
      }
    }
    if (!aiResp) {
      console.error("AI API Error:", errors);
      throw new Error(`Falha na comunicação com a IA: ${errors.join(" | ")}`);
    }

    const aiData = await aiResp.json();
    const content = aiData.choices?.[0]?.message?.content || "";
    let productInfo;
    try {
      productInfo = JSON.parse(content.replace(/```json/g, "").replace(/```/g, "").trim());
    } catch (e) {
      console.error("Failed to parse AI response:", content);
      throw new Error("Falha ao processar informações do produto via IA");
    }

    const finalProduct = {
      ean: ean || null,
      ...productInfo,
      image_url: feedProduct?.image_link || null,
    };

    // 5. Save to cache if we have an EAN
    if (ean) {
      await supabase.from("product_info_cache").upsert(finalProduct);
    }

    return new Response(JSON.stringify(finalProduct), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("Function error:", err.message);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
