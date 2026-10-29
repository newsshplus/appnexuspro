import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function extractJson(raw: string): unknown {
  let cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const jsonStart = cleaned.search(/[{[]/);
  if (jsonStart === -1) throw new Error("No JSON found");
  const startChar = cleaned[jsonStart];
  const endChar = startChar === "[" ? "]" : "}";
  const jsonEnd = cleaned.lastIndexOf(endChar);
  if (jsonEnd === -1 || jsonEnd <= jsonStart) {
    cleaned = cleaned.substring(jsonStart);
    const ob = (cleaned.match(/{/g) || []).length;
    const cb = (cleaned.match(/}/g) || []).length;
    const oq = (cleaned.match(/\[/g) || []).length;
    const cq = (cleaned.match(/]/g) || []).length;
    cleaned = cleaned.replace(/,\s*"[^"]*$/, "").replace(/,\s*$/, "");
    cleaned += "]".repeat(Math.max(0, oq - cq));
    cleaned += "}".repeat(Math.max(0, ob - cb));
  } else {
    cleaned = cleaned.substring(jsonStart, jsonEnd + 1);
  }
  cleaned = cleaned.replace(/,\s*}/g, "}").replace(/,\s*]/g, "]").replace(/[\x00-\x1F\x7F]/g, " ");
  return JSON.parse(cleaned);
}

async function callAI(apiKey: string, systemPrompt: string, userPrompt: string, model = "google/gemini-2.5-flash") {
  const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      max_tokens: 4000,
      temperature: 0.85,
    }),
  });

  if (response.status === 429) throw new Error("Rate limit exceeded. Try again shortly.");
  if (response.status === 402) throw new Error("AI credits exhausted.");
  if (!response.ok) {
    const t = await response.text();
    throw new Error(`AI error [${response.status}]: ${t}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || "";
  return extractJson(content);
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const body = await req.json();
    const { action, settings, video, topic, idea, duration, script, veo3, model: requestModel } = body;

    let result: unknown;

    switch (action) {
      case "analyzeTrending": {
        result = await callAI(LOVABLE_API_KEY,
          "Você é um analista de tendências virais. Responda APENAS em JSON válido.",
          `Analise tendências virais para o nicho "${settings.niche}" com avatar "${settings.avatar}" e objetivo "${settings.objective}".
Gere 6 exemplos de vídeos virais fictícios mas realistas para este nicho. JSON array:
[{"id":"v1","title":"título","analysis":"análise curta","emotions":["emoção1"],"triggers":["gatilho1"],"avgDuration":"30s"}]`
        );
        break;
      }
      case "generateTopics": {
        result = await callAI(LOVABLE_API_KEY,
          "Você é um estrategista de conteúdo viral. Responda APENAS em JSON válido.",
          `Com base no vídeo viral "${video.title}" (${video.analysis}), gere 6 tópicos derivados para o nicho "${settings.niche}".
JSON array: [{"id":"t1","title":"título","promise":"promessa","viralPotential":"Alta","difficulty":"Fácil","emotion":"curiosidade"}]`
        );
        break;
      }
      case "generateIdeas": {
        result = await callAI(LOVABLE_API_KEY,
          "Você é um criador de conteúdo viral. Responda APENAS em JSON válido.",
          `Para o tópico "${topic.title}" (${topic.promise}), gere 4 ideias de vídeo para "${settings.niche}".
JSON array: [{"id":"i1","title":"título","hook":"gancho","concept":"conceito","format":"Reels/TikTok"}]`
        );
        break;
      }
      case "generateScript": {
        result = await callAI(LOVABLE_API_KEY,
          "Você é um roteirista de vídeos virais. Responda APENAS em JSON válido.",
          `Crie um roteiro de ${duration} para a ideia "${idea.title}" (${idea.concept}). Estilo: ${settings.videoStyle}. CTA: ${settings.defaultCTA}.
JSON: {"title":"título","hook":"gancho","sections":[{"timestamp":"0-5s","text":"fala","visual":"visual","tone":"tom"}],"finalCTA":"cta","duration":"${duration}"}`
        );
        break;
      }
      case "generateAssets": {
        result = await callAI(LOVABLE_API_KEY,
          "Você é um designer de conteúdo viral. Responda APENAS em JSON válido.",
          `Para o roteiro "${script.title}", gere assets complementares.
JSON: {"thumbnailPrompt":"prompt para thumbnail","caption":"legenda","hashtags":"#hash1 #hash2","description":"descrição"}`
        );
        break;
      }
      case "generateVeo3Scripts": {
        const { topic: vTopic, context: vContext, totalDuration, clipDuration, clipCount, language, style: vStyle } = veo3;
        const langMap: Record<string, string> = { "pt-PT": "Português de Portugal", "pt-BR": "Português do Brasil", en: "English", es: "Español" };
        result = await callAI(LOVABLE_API_KEY,
          "Você é um diretor de cinema especializado em vídeos curtos para redes sociais. Responda APENAS em JSON válido.",
          `Crie ${clipCount} scripts de clips de ${clipDuration}s cada (total ${totalDuration}s) para Veo 3.
Tema: "${vTopic}". Contexto: "${vContext || 'N/A'}". Estilo: ${vStyle}. Idioma dos diálogos: ${langMap[language] || language}.

JSON array: [{"clipNumber":1,"timeRange":"0-8s","visualPrompt":"descrição visual detalhada","dialogue":"texto falado","cameraMovement":"movimento de câmera","mood":"mood","soundDesign":"design sonoro"}]

Cada clip deve ter continuidade narrativa. O primeiro clip deve ter um hook visual forte. O último deve ter CTA visual.`,
          requestModel || "google/gemini-2.5-flash"
        );
        break;
      }
      default:
        throw new Error(`Unknown action: ${action}`);
    }

    return new Response(JSON.stringify({ result }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error("viral-generate error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
