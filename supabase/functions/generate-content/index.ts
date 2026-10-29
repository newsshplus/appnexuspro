import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { resolveAiRoute } from "../_shared/ai-route.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const DEFAULT_FREE_MODEL = "groq/openai/gpt-oss-120b";
const DEFAULT_GATEWAY_MODEL = "google/gemini-3-flash-preview";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

function extractJson(raw: string): unknown {
  let cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const jsonStart = cleaned.search(/[{[]/);
  if (jsonStart === -1) throw new Error("No JSON found in response");
  const startChar = cleaned[jsonStart];
  const endChar = startChar === "[" ? "]" : "}";
  const jsonEnd = cleaned.lastIndexOf(endChar);

  if (jsonEnd === -1 || jsonEnd <= jsonStart) {
    cleaned = cleaned.substring(jsonStart);
    const openBraces = (cleaned.match(/{/g) || []).length;
    const closeBraces = (cleaned.match(/}/g) || []).length;
    const openBrackets = (cleaned.match(/\[/g) || []).length;
    const closeBrackets = (cleaned.match(/\]/g) || []).length;
    cleaned = cleaned.replace(/,\s*"[^"]*$/, "").replace(/,\s*$/, "");
    cleaned += "]".repeat(Math.max(0, openBrackets - closeBrackets));
    cleaned += "}".repeat(Math.max(0, openBraces - closeBraces));
  } else {
    cleaned = cleaned.substring(jsonStart, jsonEnd + 1);
  }

  cleaned = cleaned
    .replace(/,\s*}/g, "}")
    .replace(/,\s*]/g, "]")
    .replace(/[\x00-\x1F\x7F]/g, " ");

  return JSON.parse(cleaned);
}

async function loadSystemSettings() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const { data, error } = await supabase
    .from("system_settings")
    .select("key, value")
    .in("key", ["content_ai_model", "ai_model", "groq_api_key", "grok_api_key"]);

  if (error) {
    console.error("Error loading system settings in generate-content:", error.message);
    throw new Error("Falha ao carregar configurações do sistema.");
  }

  const settings: Record<string, string> = {};
  (data || []).forEach((item: { key: string; value: string }) => {
    settings[item.key] = item.value;
  });
  applyEnvSecrets(settings);

  return settings;
}

function extractMessageContent(aiData: any): string {
  const content = aiData?.choices?.[0]?.message?.content;

  if (typeof content === "string") return content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part?.text === "string") return part.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  if (content && typeof content === "object") {
    return JSON.stringify(content);
  }

  return "";
}

async function executeLLMTask(
  sb: any,
  category: 'vision_ocr' | 'fast_analysis' | 'deep_reasoning',
  messages: any[],
  clientModel?: string
) {
  const { data: settings } = await sb.from("system_settings").select("key, value").in("key", ["ai_model", "content_ai_model", "groq_api_key", "grok_api_key"]);
  const s: Record<string, string> = {};
  (settings || []).forEach((r: any) => { s[r.key] = r.value; });
  applyEnvSecrets(s);

  const { data: registryModels } = await sb
    .from('ai_model_registry')
    .select('*')
    .eq('category', category)
    .eq('is_active', true)
    .order('is_free', { ascending: false });

  const modelsToTry: { model_id: string; provider: string; [key: string]: any }[] = registryModels || [];

  // Grade do Admin (aba IA): caso de uso "Geração de Copy & Títulos".
  const route = await resolveAiRoute(sb, "copy", s.content_ai_model || s.ai_model || DEFAULT_GATEWAY_MODEL);
  const routeMaxTokens = route.maxTokens;

  const preferredModel = clientModel || (route.provider === "groq" ? `groq/${route.model}` : "");
  if (preferredModel.startsWith("groq/") && s.groq_api_key) {
    const mId = preferredModel.replace("groq/", "");
    if (!modelsToTry.find(m => m.model_id === mId)) {
      modelsToTry.unshift({ model_id: mId, provider: 'groq' });
    }
  }

  for (const modelConfig of modelsToTry) {
    try {
      const isGroq = modelConfig.provider === 'groq';
      const apiUrl = isGroq ? "https://api.groq.com/openai/v1/chat/completions" : "https://ai.gateway.lovable.dev/v1/chat/completions";
      const apiKey = isGroq ? s.groq_api_key : LOVABLE_API_KEY;

      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelConfig.model_id, messages, max_tokens: routeMaxTokens }),
      });

      if (response.ok) return response;
      if (response.status === 404 || response.status === 400) {
        await sb.from('ai_model_registry').update({ is_active: false }).eq('model_id', modelConfig.model_id);
      }
    } catch (err) {
      console.error(`Error calling model ${modelConfig.model_id}:`, err);
    }
  }

  return fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: DEFAULT_GATEWAY_MODEL, messages, max_tokens: routeMaxTokens }),
  });
}


async function requestStructuredJson({
  sb,
  clientModel,
  systemPrompt,
  userPrompt,
  maxTokens,
  temperature,
}: {
  sb: any;
  clientModel?: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
}) {
  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  const response = await executeLLMTask(sb, 'deep_reasoning', messages, clientModel);

  if (response.status === 402) {
    throw new Error("Créditos de IA esgotados. Adicione mais créditos em Settings > Workspace > Usage.");
  }

  if (response.status === 429) {
    throw new Error("Limite de requisições atingido. Aguarde alguns segundos e tente novamente.");
  }

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`AI API error [${response.status}]: ${errText}`);
  }

  const aiData = await response.json();
  return extractJson(extractMessageContent(aiData));
}


serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // O catch do bloco abaixo reconstrói a resposta de viral_hooks, então precisa
  // destes campos. Eles ficavam declarados dentro do try e, em qualquer erro,
  // o fallback estourava ReferenceError em vez de devolver a mensagem real.
  let mode: string | undefined;
  let topic: string | undefined;
  let language_instruction: string | undefined;
  let model: string | undefined;
  let custom_master_prompt: string | undefined;

  try {
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const body = await req.json();
    ({ mode, topic, language_instruction, model, custom_master_prompt } = body);
    const { platform, format, tone, audience, objective, formats } = body;

    if (mode === "social_consultant") {
      const { data: promptData, error: promptError } = await supabase.from("system_settings").select("value").eq("key", "prompt_social_consultant").maybeSingle();
      if (promptError) console.warn("Failed to fetch custom social consultant prompt:", promptError.message);
      const formatsStr = formats && formats.length > 0 ? formats.join(", ") : "Reels, Stories";
      const consultantPrompt = promptData?.value || `Você é um CONSULTOR ESPECIALISTA em redes sociais, focado em criadores de conteúdo que buscam crescimento orgânico e influência (não vendas diretas). Seu público são pessoas SEM experiência em postagens.

INSTRUÇÃO DE IDIOMA:
${language_instruction || "Escreva em Português do Brasil."}

REDE SOCIAL: ${platform || "Instagram"}
FORMATOS SELECIONADOS: ${formatsStr}
TEMA/IDEIA DO CRIADOR: "${topic}"
PÚBLICO-ALVO: ${audience || "Público geral"}
OBJETIVO: ${objective || "Crescimento de perfil e engajamento"}
TOM: ${tone || "Casual e acessível"}

IMPORTANTE: Seja CONCISO. Para cada formato, crie no máximo 2 vídeos (não 3). Cada roteiro deve ter no máximo 4 seções. Isso é essencial para manter a resposta dentro do limite.

Gere um PLANO DE CONTEÚDO PRÁTICO. Para CADA formato selecionado:

1. CAPAS para sequência de vídeos com textos curtos e chamativos, cores e estilo visual.
2. ROTEIRO para cada vídeo com: texto a ser falado (com [PAUSA], [ÊNFASE]), entonação, gestos/movimentos, duração e dica de cenário.
3. SUGESTÕES VISUAIS: paleta de cores, tipografia, elementos gráficos, música/mood, iluminação, transições.

Responda em JSON válido:
{
  "platform_tips": "dicas gerais curtas",
  "content_plan": [
    {
      "format": "nome do formato",
      "series_title": "título da série",
      "covers": [
        {"video_number": 1, "cover_text": "texto", "visual_style": "estilo", "colors": "cores"}
      ],
      "scripts": [
        {
          "video_number": 1, "title": "título", "duration": "duração", "setting": "cenário",
          "sections": [
            {"timestamp": "0-3s", "text": "fala", "tone": "entonação", "action": "gesto", "camera": "câmera"}
          ]
        }
      ],
      "visual_suggestions": {
        "color_palette": ["cor1", "cor2"],
        "typography": "fonte",
        "graphics": ["elemento1"],
        "music_mood": "mood",
        "lighting": "iluminação",
        "transitions": ["transição1"]
      }
    }
  ],
  "growth_tips": ["dica1", "dica2"],
  "posting_schedule": "horário e frequência",
  "engagement_hooks": ["gancho1", "gancho2"]
}`;

      const parsed = await requestStructuredJson({
        sb: supabase,
        clientModel: model,
        systemPrompt: "Você é um consultor de redes sociais. Responda APENAS em JSON válido, sem texto extra. Seja conciso.",
        userPrompt: consultantPrompt,
        maxTokens: 6000,
        temperature: 0.85,
      });


      return new Response(JSON.stringify(parsed), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (mode === "expand") {
      const { data: promptData, error: promptError } = await supabase.from("system_settings").select("value").eq("key", "prompt_idea_to_content").maybeSingle();
      if (promptError) console.warn("Failed to fetch custom idea to content prompt:", promptError.message);
      const expandPrompt = promptData?.value || `Você é um estrategista de conteúdo viral de elite. A partir de uma ideia bruta, crie um plano de conteúdo COMPLETO e INOVADOR.

INSTRUÇÃO DE IDIOMA:
${language_instruction || "Escreva em Português do Brasil."}

IDEIA BRUTA: "${topic}"
PÚBLICO-ALVO: ${audience || "Público geral"}
OBJETIVO: ${objective || "Engajamento e viralização"}
PLATAFORMA: ${platform || "Instagram"}
FORMATO: ${format || "Feed"}
TOM: ${tone || "Profissional"}

Crie algo ORIGINAL. Use psicologia comportamental. O hook deve causar ruptura de padrão. Gere gatilhos mentais específicos e palavras-chave de alto impacto.

Responda em JSON válido:
{
  "copy": "texto principal completo do post",
  "hook": "frase de abertura impactante",
  "cta": "chamada para ação",
  "hashtags": "#hashtag1 #hashtag2 ...",
  "keywords": ["kw1", "kw2", "kw3", "kw4", "kw5"],
  "mental_triggers": ["gatilho1: explicação", "gatilho2: explicação", "gatilho3: explicação"],
  "content_angle": "ângulo criativo escolhido",
  "viral_score": 85,
  "variations": [
    {"angle": "ângulo alt 1", "hook": "hook alt 1"},
    {"angle": "ângulo alt 2", "hook": "hook alt 2"},
    {"angle": "ângulo alt 3", "hook": "hook alt 3"}
  ]
}`;

      const parsed = await requestStructuredJson({
        sb: supabase,
        clientModel: model,
        systemPrompt: "Você é um estrategista de conteúdo viral. Responda APENAS em JSON válido.",
        userPrompt: expandPrompt,
        maxTokens: 3000,
        temperature: 0.9,
      });


      return new Response(JSON.stringify(parsed), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (mode === "creative_studio") {
      const { data: promptData, error: promptError } = await supabase.from("system_settings").select("value").eq("key", "prompt_creative_studio").maybeSingle();
      if (promptError) console.warn("Failed to fetch custom creative studio prompt:", promptError.message);
      const creativeStudioPrompt = promptData?.value || `Você é um estrategista de conteúdo visionário e especialista em marketing viral. Sua tarefa é analisar a ideia fornecida e gerar três opções de formatos de postagem disruptivos e com alto potencial de viralização, baseando-se nas tendências virais atuais do mercado.
    
    Para cada opção, você deve fornecer:
    a. Um título persuasivo, visionário e otimizado para engajamento (viral hook).
    b. Uma breve descrição do formato e por que ele é altamente eficaz para essa ideia no cenário atual.
    c. Três pontos chave ou gatilhos mentais avançados aplicáveis ao formato e à ideia, focados em ruptura de padrão e retenção.
    d. Um exemplo conciso de "call-to-action" (CTA) magnético.
    e. A plataforma ideal recomendada (Ex: Instagram, TikTok, LinkedIn).
    f. O formato específico ideal dentro da plataforma (Se for Instagram: Reels, Stories, Feed ou Carrossel. Se for TikTok: Vídeo Curto, Carrossel. Se for LinkedIn: Post, Artigo).
    g. O tom de voz ideal (Ex: Educativo, Humorístico, Profissional, Inspiracional, Casual).
    h. Uma sugestão de público-alvo específico para essa ideia.
    
    As opções devem priorizar a originalidade, o impacto visual e a facilidade de compartilhamento.

IDEIA BRUTA: "${topic}"

INSTRUÇÃO DE IDIOMA OBRIGATÓRIA:
${language_instruction || "Escreva em Português do Brasil."}

${custom_master_prompt ? `DIRETRIZ MESTRE ADICIONAL (SIGA RIGOROSAMENTE):
${custom_master_prompt}` : ""}

Responda em JSON válido com a seguinte estrutura:
{
  "opcoes_sugeridas": [
    {
      "id": "1",
      "formato": "Nome do Formato",
      "titulo_sugerido": "Título Curto e Impactante",
      "descricao_formato": "Explicação sobre o formato.",
      "gatilhos_mentais": [
        "Gatilho 1: Descrição",
        "Gatilho 2: Descrição",
        "Gatilho 3: Descrição"
      ],
      "exemplo_cta": "Texto do CTA",
      "plataforma": "instagram",
      "formato_especifico": "Reels",
      "tom_voz": "Educativo",
      "publico_alvo": "Descrição curta do público"
    }
  ]
}
Nota: Em 'plataforma', use apenas o slug (instagram, tiktok, linkedin, facebook). Em 'formato_especifico', use o nome exato. Em 'tom_voz', use um dos: Profissional, Casual, Inspiracional, Urgente, Humorístico, Educativo.`;

      const parsed = await requestStructuredJson({
        sb: supabase,
        clientModel: model,
        systemPrompt: "Você é um especialista em marketing e copywriting. Responda APENAS em JSON válido.",
        userPrompt: creativeStudioPrompt,
        maxTokens: 3000,
        temperature: 0.8,
      });


      return new Response(JSON.stringify(parsed), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!topic || !platform || !format || !tone || !audience || !objective) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: promptData, error: promptError } = await supabase.from("system_settings").select("value").eq("key", "prompt_detailed_generation").maybeSingle();
    if (promptError) console.warn("Failed to fetch custom detailed generation prompt:", promptError.message);
    const prompt = promptData?.value || `Você é um especialista em marketing digital e copywriting.

INSTRUÇÃO DE IDIOMA OBRIGATÓRIA:
${language_instruction}
Todo o conteúdo DEVE estar no idioma especificado acima.

Crie conteúdo para ${platform} no formato ${format}.
Tema: ${topic} | Tom: ${tone} | Público: ${audience} | Objetivo: ${objective}

Responda em JSON válido:
{
  "copy": "texto principal do post",
  "hashtags": "#hashtag1 #hashtag2 ...",
  "hook": "frase de abertura",
  "cta": "chamada para ação",
  "keywords": ["palavra1", "palavra2", "palavra3"],
  "mental_triggers": ["gatilho1", "gatilho2", "gatilho3"]
}`;

    const parsed = await requestStructuredJson({
      sb: supabase,
      clientModel: model,
      systemPrompt: "Você é um copywriter especialista. Responda APENAS em JSON válido.",
      userPrompt: prompt,
      maxTokens: 2000,
      temperature: 0.8,
    });


    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    if (mode === "viral_hooks") {
      const { data: promptData, error: promptError } = await supabase.from("system_settings").select("value").eq("key", "prompt_viral_hooks").maybeSingle();
      if (promptError) console.warn("Failed to fetch custom viral hooks prompt:", promptError.message);
      const viralHooksPrompt = promptData?.value || `Você é um especialista em marketing viral e frases de impacto. Sua tarefa é criar títulos e frases curtas (máximo 15 palavras) que sejam altamente compartilháveis, motivacionais e quebrem padrões.

INSTRUÇÕES:
- Tema Base: "${topic}"
- Idioma: ${language_instruction || "Português do Brasil"}
- Estilo: Use perguntas retóricas, elipses (...) para suspense, e conclusões fortes.

${custom_master_prompt ? `DIRETRIZ MESTRE ADICIONAL (SIGA RIGOROSAMENTE):
${custom_master_prompt}` : ""}

Gere de 3 a 5 frases que sigam esses padrões.

Responda em JSON válido:
{
  "frases": [
    "Frase 1",
    "Frase 2",
    "Frase 3"
  ]
}`;

      const parsed = await requestStructuredJson({
        sb: supabase,
        clientModel: model,
        systemPrompt: "Você é um gerador de frases virais. Responda APENAS em JSON válido.",
        userPrompt: viralHooksPrompt,
        maxTokens: 1000,
        temperature: 0.9,
      });


      return new Response(JSON.stringify(parsed), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error("Content generation error:", msg);
    const status = msg.includes("Créditos") ? 402 : msg.includes("Limite") ? 429 : 500;
    return new Response(JSON.stringify({ error: msg }), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
