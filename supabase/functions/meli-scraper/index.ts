import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.38.4'

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const { url } = await req.json();
    if (!url) throw new Error("URL is required");

    console.log(`Analyzing URL: ${url}`);

    // Extracting ID from various Meli URL formats
    const idMatch = url.match(/MLB-?(\d+)/i) || url.match(/MLBU-?(\d+)/i) || url.match(/\/p\/MLB(\d+)/i);
    let productId = "";
    if (idMatch) {
      // For /p/MLB... format, idMatch[1] is the number
      if (url.includes("/p/MLB")) {
        productId = "MLB" + idMatch[1];
      } else {
        productId = idMatch[0].replace(/-/g, '').toUpperCase();
      }
    }

    // Step 1: Use Mercado Livre API for reliable data instead of scraping
    let apiData: any = null;
    let images: string[] = [];
    
    if (productId) {
      console.log(`Fetching from Mercado Livre API for ID: ${productId}`);
      
      const apiUrl = `https://api.mercadolibre.com/items/${productId}`;
      try {
        const itemResp = await fetch(apiUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36",
            "Accept": "application/json",
          }
        });
        
        console.log(`API response status: ${itemResp.status}`);
        
        if (itemResp.ok) {
          apiData = await itemResp.json();
          images = apiData.pictures?.map((p: any) => p.url) || [];
          console.log(`API Data fetched successfully: ${apiData.title}`);
        } else if (itemResp.status === 403 || itemResp.status === 404) {
          console.log("Main API failed, trying description fallback...");
          // Try a different endpoint that might be less restricted
          const publicUrl = `https://api.mercadolibre.com/items/${productId}/description`;
          const descResp = await fetch(publicUrl);
          if (descResp.ok) {
            const desc = await descResp.json();
            apiData = { id: productId, plain_text: desc.plain_text };
            console.log("Fetched description as fallback");
          }
        }
      } catch (e) {
        console.error(`API Fetch error: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // Step 2: Scraping fallback with better headers if API fails
    let bodyText = "";
    let dataContext = "";
    
    if (!apiData || (!apiData.title && !apiData.plain_text)) {
      console.log("Falling back to scraping...");
      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
          "Accept-Language": "pt-BR,pt;q=0.9",
        },
      });
      
      const html = await response.text();
      console.log(`Scraping fetch status: ${response.status}`);
      
      if (html.includes("suspicious-traffic-frontend")) {
        console.warn("Detected suspicious traffic blocking");
      }
    
      // Extract JSON context
      const jsonMatch = html.match(/window\.__PRELOADED_STATE__\s*=\s*({.*?});/s) || 
                        html.match(/Object\.assign\(window\.__PRELOADED_STATE__,\s*({.*?})\);/s) ||
                        html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/);
      
      if (jsonMatch) {
        dataContext = jsonMatch[1];
      }

      // Get plain text
      bodyText = html.replace(/<script[\s\S]*?<\/script>/gi, '')
                          .replace(/<style[\s\S]*?<\/style>/gi, '')
                          .replace(/<[^>]+>/g, ' ')
                          .replace(/\s+/g, ' ')
                          .substring(0, 45000);
    } else {
      // Use API data for prompt context
      dataContext = JSON.stringify(apiData);
      bodyText = `Título: ${apiData.title || "N/A"}. Preço: ${apiData.price || "N/A"}. Condição: ${apiData.condition || "N/A"}. Descrição: ${apiData.plain_text || "N/A"}. Imagens: ${images.length}`;
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    
    // Fetch active model from system_settings
    const { data: settingsData } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'ai_model')
      .single();
    
    let activeModel = settingsData?.value || "google/gemini-2.5-flash";
    
    // Validate if model is supported by AI Gateway
    const supportedModels = [
      "openai/gpt-5-mini", "openai/gpt-5", "openai/gpt-5-nano", "openai/gpt-5.2", 
      "openai/gpt-5.4", "openai/gpt-5.4-mini", "openai/gpt-5.4-nano", "openai/gpt-5.4-pro", 
      "openai/gpt-5.5", "openai/gpt-5.5-pro", "google/gemini-2.5-pro", "google/gemini-2.5-flash", 
      "google/gemini-2.5-flash-lite", "google/gemini-2.5-flash-image", "google/gemini-3-flash-preview", 
      "google/gemini-3-pro-image-preview", "google/gemini-3.1-flash-lite-preview", 
      "google/gemini-3.1-pro-preview", "google/gemini-3.1-flash-image-preview"
    ];

    if (!supportedModels.includes(activeModel)) {
      console.warn(`Model ${activeModel} not supported by AI Gateway. Falling back to google/gemini-2.5-flash.`);
      activeModel = "google/gemini-2.5-flash";
    }
    console.log(`Using active model: ${activeModel}`);
    
    // Step 2: Main Analysis Prompt
    const prompt = `
      Analise este anúncio de e-commerce (Mercado Livre).
      Extraia: Título, Preço (BRL), Descrição, Ficha Técnica, Contagem de Imagens.
      Avalie qualitativamente:
      1. Visibilidade: Qual a probabilidade de ser encontrado nas buscas? (0-100)
      2. Conversão: O quão persuasivo é o anúncio para convencer o cliente a comprar? (0-100)
      3. Parecer da IA: Um texto detalhado sobre a qualidade geral.
      4. Análise de Fotos: Comentário sobre a qualidade das fotos.

      Retorne APENAS um objeto JSON:
      {
        "id": "MLB ID",
        "title": "Título exato",
        "price": number,
        "description": "Texto da descrição",
        "technical_specs": [{"label": "string", "value": "string"}],
        "images_count": number,
        "visibility_score": number,
        "conversion_score": number,
        "ai_opinion": "Seu parecer detalhado aqui",
        "photo_analysis": "Sua análise das fotos aqui",
        "health_score_estimate": number
      }

      Imagens fornecidas (URLs): ${JSON.stringify(images)}
      JSON Data: ${dataContext ? dataContext.substring(0, 20000) : "Not found"}
      Body Text: ${bodyText}
    `;

    const aiResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: activeModel,
        messages: [
          { role: "system", content: "Você é um especialista sênior em e-commerce e copywriting." },
          { role: "user", content: prompt }
        ],
        response_format: { type: "json_object" }
      }),
    });

    const aiData = await aiResp.json();
    console.log(`AI Response Status: ${aiResp.status}`);
    if (aiData.error) {
      console.error(`AI Gateway Error: ${JSON.stringify(aiData.error)}`);
      throw new Error(`Erro na IA: ${aiData.error.message || "Falha na comunicação"}`);
    }
    if (!aiData.choices?.[0]?.message?.content) {
      console.error(`Unexpected AI Response format: ${JSON.stringify(aiData)}`);
      throw new Error("Falha na IA principal: Resposta vazia ou inválida.");
    }
    const scrapedData = JSON.parse(aiData.choices[0].message.content);

    // Step 3: SEO Enrichment
    const seoPrompt = `
      Com base nestes dados:
      Título: "${scrapedData.title}"
      Preço: ${scrapedData.price}
      
      Forneça:
      1. Título otimizado (max 60 chars)
      2. 3 sugestões de SEO
      3. Check de imagens
      4. Simulação de 3 concorrentes (Nome, Preço, Vendas, Medalha)

      Retorne APENAS um objeto JSON:
      {
        "title_score": number,
        "optimized_title": "string",
        "suggestions": ["string", "string", "string"],
        "image_checks": [{"label": "string", "pass": boolean}],
        "competitors": [{"name": "string", "price": number, "sales": "string", "badge": "string", "rank": number}]
      }
    `;

    const seoResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: activeModel,
        messages: [
          { role: "system", content: "Você é um especialista em SEO para e-commerce." },
          { role: "user", content: seoPrompt }
        ],
        response_format: { type: "json_object" }
      }),
    });

    const seoData = await seoResp.json();
    const seoResult = JSON.parse(seoData.choices[0].message.content);

    const finalResult = {
      id: scrapedData.id || productId,
      title: {
        current: scrapedData.title,
        score: seoResult.title_score || 0,
        suggestions: seoResult.suggestions || [],
        optimized: seoResult.optimized_title || ""
      },
      healthScore: scrapedData.health_score_estimate || 50,
      visibilityScore: scrapedData.visibility_score || 50,
      conversionScore: scrapedData.conversion_score || 50,
      aiOpinion: scrapedData.ai_opinion || "",
      photoAnalysis: scrapedData.photo_analysis || "",
      images: {
        count: scrapedData.images_count || 0,
        quality: (scrapedData.images_count || 0) > 5 ? "Alta" : "Média",
        checks: seoResult.image_checks || []
      },
      specs: {
        completion: Math.min(100, ((scrapedData.technical_specs?.length || 0) / 10) * 100),
        data: scrapedData.technical_specs || []
      },
      description: {
        text: scrapedData.description || "",
        quality: (scrapedData.description?.length || 0) > 500 ? "Excelente" : "Média",
        highlights: ["Garantia", "Envio Imediato"]
      },
      price: scrapedData.price || null,
      competitors: seoResult.competitors || []
    };

    return new Response(JSON.stringify(finalResult), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error(`Error: ${err.message}`);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
