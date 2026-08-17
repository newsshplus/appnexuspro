import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_MODEL = "google/gemini-2.5-flash";

interface AiConfig { model: string; apiUrl: string; apiKey: string }

async function getAiConfig(clientEngine?: string): Promise<AiConfig> {
  const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") || "";
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, key);
    
    // Se o cliente enviou um motor específico, usamos ele, senão buscamos o padrão
    let model = clientEngine;
    
    const { data } = await sb.from("system_settings").select("key, value").in("key", ["ai_model", "groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key"]);
    const s: Record<string, string> = {};
    (data || []).forEach((r: any) => { s[r.key] = r.value; });
    
    if (!model) {
      model = s.ai_model || DEFAULT_MODEL;
    }

    if (model.startsWith("groq/")) {
      const apiKey = s.groq_api_key || Deno.env.get("GROQ_API_KEY");
      if (apiKey) return { model: model.replace("groq/", ""), apiUrl: "https://api.groq.com/openai/v1/chat/completions", apiKey };
    }
    
    if (model.startsWith("grok/")) {
      const apiKey = s.grok_api_key || Deno.env.get("GROK_API_KEY");
      if (apiKey) return { model: model.replace("grok/", ""), apiUrl: "https://api.x.ai/v1/chat/completions", apiKey };
    }

    if (model.startsWith("openai/") && s.openai_api_key) {
      return { model: model.replace("openai/", ""), apiUrl: "https://api.openai.com/v1/chat/completions", apiKey: s.openai_api_key };
    }
    
    return { model, apiUrl: "https://ai.gateway.lovable.dev/v1/chat/completions", apiKey: LOVABLE_API_KEY };
  } catch {
    return { model: DEFAULT_MODEL, apiUrl: "https://ai.gateway.lovable.dev/v1/chat/completions", apiKey: LOVABLE_API_KEY };
  }
}
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function extractJson(raw: string): unknown {
  let cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();

  const start = cleaned.search(/[\{\[]/);
  const startChar = start !== -1 ? cleaned[start] : null;
  const endChar = startChar === "[" ? "]" : "}";
  const end = cleaned.lastIndexOf(endChar);

  if (start === -1 || end === -1 || end <= start) throw new Error("No JSON found in response");

  cleaned = cleaned.substring(start, end + 1);

  try {
    return JSON.parse(cleaned);
  } catch {
    // fix common LLM issues
    cleaned = cleaned
      .replace(/,\s*}/g, "}")
      .replace(/,\s*]/g, "]")
      .replace(/[\x00-\x1F\x7F]/g, "")
      .replace(/\n/g, " ");
    return JSON.parse(cleaned);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { description, imageBase64, mode, engine: clientEngine } = await req.json();
    const isAudit = mode === "audit";

    const auditPrompt = `Você é um auditor fiscal especialista em classificação NCM e otimização tributária no Brasil (SC).

OBJETIVO PRINCIPAL: Analisar o NCM atual do produto e determinar se:
1. O NCM está CORRETO para o produto descrito
2. Existe um NCM MELHOR que reduza a carga tributária (IPI, II, PIS/COFINS) de forma legal
3. Se o NCM atual está ERRADO, indicar o NCM correto

REGRAS:
- Se o NCM atual já é o melhor, confirme-o como ncm_sugerido igual ao atual
- Se encontrar NCM com menor IPI/II que seja tecnicamente justificável, sugira a troca
- Sempre cite a justificativa NESH (Notas Explicativas do Sistema Harmonizado) e RGI
- Avalie o risco fiscal: BAIXO (seguro), MEDIO (defensável), ALTO (arriscado)
- Calcule a economia potencial quando sugerir troca
- IMPORTANTE: Retorne SOMENTE o JSON, sem texto antes ou depois, sem markdown.

Formato JSON obrigatório:
{"cenarios":[{"tipo":"ENQUADRAMENTO PADRÃO (CONSERVADOR)","risco":"BAIXO","ncm":"00000000","confianca":90,"ii_percent":0,"ipi_percent":0,"pis_cof":"PIS 1,65% + COFINS 7,6%","icms_est":"SC 17%","embasamento_nesh":"justificativa","fundamento_menor_taxa":"explicação","exposicao_multa":"risco"}]}`;

    const classifyPrompt = `Você é um auditor fiscal especialista em classificação NCM (Nomenclatura Comum do Mercosul) e TIPI brasileira.

CONTEXTO: Empresa em SANTA CATARINA (SC), vende para todo o Brasil.

Analise o produto e retorne cenários de classificação NCM (1 a 3).
- IMPORTANTE: Retorne SOMENTE o JSON, sem texto antes ou depois, sem markdown.

Formato JSON obrigatório:
{"cenarios":[{"tipo":"ENQUADRAMENTO PADRÃO (CONSERVADOR)","risco":"BAIXO","ncm":"00000000","confianca":90,"ii_percent":0,"ipi_percent":0,"pis_cof":"PIS 1,65% + COFINS 7,6%","icms_est":"SC 17%","embasamento_nesh":"justificativa NESH/RGI","fundamento_menor_taxa":"explicação","exposicao_multa":"análise de risco"}]}`;

    const systemPrompt = isAudit ? auditPrompt : classifyPrompt;

    const userContent: any[] = [];
    if (description) {
      userContent.push({ type: "text", text: `Produto: ${description}\n\nClassifique com cenários NCM. Retorne SOMENTE JSON válido.` });
    }
    if (imageBase64) {
      userContent.push({ type: "image_url", image_url: { url: imageBase64 } });
      if (!description) {
        userContent.push({ type: "text", text: "Analise este produto e retorne SOMENTE JSON válido com cenários NCM." });
      }
    }
    if (userContent.length === 0) {
      throw new Error("Forneça uma descrição ou imagem do produto.");
    }

    // Retry logic with backoff for rate limits
    let lastError: Error | null = null;
    const aiConfig = await getAiConfig(clientEngine);
    if (!aiConfig.apiKey) throw new Error("API key de IA não configurada");

    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) {
        await new Promise(r => setTimeout(r, attempt * 5000));
      }

      const response = await fetch(aiConfig.apiUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${aiConfig.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: aiConfig.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent },
          ],
        }),
      });

      if (response.status === 429) {
        lastError = new Error("Rate limit excedido");
        console.warn(`Rate limited, attempt ${attempt + 1}/3`);
        continue;
      }

      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Créditos insuficientes. Adicione créditos no workspace." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!response.ok) {
        const t = await response.text();
        console.error("AI gateway error:", response.status, t);
        throw new Error(`AI gateway error: ${response.status}`);
      }

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || "";

      try {
        const parsed = extractJson(content);
        return new Response(JSON.stringify(parsed), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (parseErr) {
        console.error("JSON parse failed, attempt", attempt + 1, "raw:", content.substring(0, 500));
        lastError = parseErr instanceof Error ? parseErr : new Error(String(parseErr));
        continue; // retry — model may return valid JSON on next attempt
      }
    }

    // All retries exhausted
    const errMsg = lastError?.message?.includes("Rate limit")
      ? "Rate limit excedido. Tente novamente em alguns segundos."
      : "AI retornou formato inválido após múltiplas tentativas.";
    const status = lastError?.message?.includes("Rate limit") ? 429 : 500;

    return new Response(JSON.stringify({ error: errMsg }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("classify-ncm error:", e);
    const msg = e instanceof Error ? e.message : "Unknown error";
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
