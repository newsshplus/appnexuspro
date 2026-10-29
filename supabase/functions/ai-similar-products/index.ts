import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_GATEWAY_MODEL = "google/gemini-2.0-flash";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

async function loadSystemSettings(supabase: any) {
  const { data } = await supabase
    .from("system_settings")
    .select("key, value")
    .in("key", ["content_ai_model", "ai_model", "groq_api_key", "grok_api_key"]);

  const settings: Record<string, string> = {};
  (data || []).forEach((item: { key: string; value: string }) => {
    settings[item.key] = item.value;
  });
  applyEnvSecrets(settings);

  return settings;
}

function extractJson(raw: string): any {
  let cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const jsonStart = cleaned.search(/[{[]/);
  if (jsonStart === -1) throw new Error("No JSON found in response");
  cleaned = cleaned.substring(jsonStart);
  const jsonEnd = cleaned.lastIndexOf(cleaned[0] === "{" ? "}" : "]");
  if (jsonEnd !== -1) {
    cleaned = cleaned.substring(0, jsonEnd + 1);
  }
  return JSON.parse(cleaned);
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { productName, sku, brand } = await req.json();

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const settings = await loadSystemSettings(supabase);
    
    // 1. Search web via Search Engine tool if possible
    let webResults: any[] = [];
    try {
      const searchQuery = (productName.replace(/strom/gi, '').trim() + " " + (brand || "")).trim() + " preço brasil";
      
      const searchResp = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: Deno.env.get("TAVILY_API_KEY"),
          query: searchQuery,
          search_depth: "advanced",
          include_domains: ["mercadolivre.com.br", "amazon.com.br", "lojadomecanico.com.br", "magazineluiza.com.br", "ferramentasemgeral.com.br", "leroymerlin.com.br"],
          max_results: 5
        })
      });

      if (searchResp.ok) {
        const searchData = await searchResp.json();
        webResults = searchData.results || [];
      }
    } catch (e) {
      console.log("Web search failed, falling back");
    }

    const prompt = `Você é um buscador especializado em e-commerce no Brasil.
    O produto alvo é: "${productName}" ${sku ? `(SKU: ${sku})` : ""} ${brand ? `(Marca: ${brand})` : ""}.
    
    ${webResults.length > 0 ? `Resultados reais encontrados: ${JSON.stringify(webResults.map(r => ({ title: r.title, url: r.url })))}` : ''}

    Encontre produtos REAIS em lojas brasileiras concorrentes.
    
    Retorne APENAS um JSON no formato:
    {
      "results": [
        {
          "name": "Nome do Produto",
          "price": 1250.00,
          "seller": "Loja",
          "link": "URL_DO_PRODUTO_OU_GOOGLE_SHOPPING",
          "image_url": "URL_IMAGEM"
        }
      ],
      "ai_search_terms": ["Termos"],
      "characteristics": ["Specs"]
    }`;

    // Grade do Admin (aba IA): caso de uso "Geração de Copy & Títulos".
    const route = await resolveAiRoute(supabase, "copy", DEFAULT_GATEWAY_MODEL);
    const model = route.model;

    const aiResp = await fetch(route.apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${route.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: model,
        messages: [
          { role: "system", content: "Assistente de inteligência competitiva." },
          { role: "user", content: prompt }
        ],
        temperature: 0.3,
        max_tokens: route.maxTokens,
      }),
    });

    if (!aiResp.ok) {
      const errorDetail = await aiResp.text();
      console.error(`AI API Error (${model}):`, errorDetail);
      throw new Error(`AI API Error: ${aiResp.status} - ${errorDetail}`);
    }

    const aiData = await aiResp.json();
    const content = aiData.choices?.[0]?.message?.content || "";
    const parsedData = extractJson(content);

    // 2. Complement with local DB
    const { data: dbCompetitors } = await supabase
      .from("magento_competitor_prices")
      .select("*")
      .or(`product_name.ilike.%${productName}%,sku.ilike.%${sku || 'NONEXISTENT'}%`)
      .limit(5);

    if (dbCompetitors) {
      dbCompetitors.forEach(r => {
        if (r.competitor_price) {
          const alreadyExists = parsedData.results.find((existing: any) => existing.link === r.competitor_url);
          if (!alreadyExists) {
            parsedData.results.push({
              name: r.product_name,
              price: r.competitor_price,
              seller: r.competitor_name || "Concorrente",
              link: r.competitor_url,
              image_url: null
            });
          }
        }
      });
    }

    return new Response(JSON.stringify({ 
      results: parsedData.results.slice(0, 15), 
      ai_search_terms: parsedData.ai_search_terms,
      characteristics: parsedData.characteristics
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("Function error details:", err.message);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
