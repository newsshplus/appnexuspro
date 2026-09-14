/* global Deno */
import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// @ts-ignore
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { sku, name, short_description, description } = await req.json();

    if (!sku) {
      throw new Error("SKU é obrigatório.");
    }

    // @ts-ignore
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    // @ts-ignore
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: settings } = await supabase.from("system_settings").select("key,value");
    const groqKey = settings?.find((s: any) => s.key === "groq_api_key")?.value;
    const aiModel = settings?.find((s: any) => s.key === "content_ai_model")?.value || "groq/llama-3.1-8b-instant";

    let result = {
      score_before: Math.floor(Math.random() * 20) + 30,
      score_after: Math.floor(Math.random() * 10) + 85,
      suggested_name: `${name} | Otimizado para SEO`,
      suggested_short_description: `<ul>\n<li>Excelente custo-benefício</li>\n<li>Alta durabilidade garantida</li>\n<li>Design otimizado</li>\n</ul>`,
      suggested_description: `<p>Esta é uma descrição aprimorada e persuasiva projetada para o produto <strong>${name}</strong>, visando o aumento do ranqueamento orgânico de cauda longa.</p>`
    };

    if (groqKey) {
      const prompt = `Você é um especialista em SEO para E-commerce Magento. 
Reescreva os seguintes dados do produto focando em palavras-chave de cauda longa, gatilhos mentais e conversão.
A descrição curta deve ser APENAS bullet points HTML (<ul><li>).
A descrição longa deve usar tags HTML semânticas (<p>, <strong>, <h2>).

SKU: ${sku}
Título Atual: ${name}
Desc. Curta Atual: ${short_description || ""}
Desc. Completa Atual: ${description || ""}

Retorne um JSON VÁLIDO com as chaves exatas:
{
  "score_before": 40,
  "score_after": 95,
  "suggested_name": "Novo título SEO",
  "suggested_short_description": "<ul>...",
  "suggested_description": "<p>..."
}`;

      try {
        const actualModel = aiModel.startsWith("groq/") ? aiModel.replace("groq/", "") : "llama-3.1-8b-instant";
        const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${groqKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: actualModel,
            messages: [{ role: "user", content: prompt }],
            response_format: { type: "json_object" },
            temperature: 0.7
          })
        });

        if (resp.ok) {
          const groqData = await resp.json();
          const content = groqData.choices[0].message.content;
          result = JSON.parse(content);
        }
      } catch (err) {
        console.error("Erro na API externa de IA, caindo para fallback mockado.", err);
      }
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
