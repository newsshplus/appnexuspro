import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";

const DEFAULT_MODEL = "openai/gpt-oss-120b";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") || "";

interface AiConfig { model: string; apiUrl: string; apiKey: string }

async function executeLLMTask(
  sb: any,
  category: 'vision_ocr' | 'fast_analysis' | 'deep_reasoning',
  messages: any[]
) {
  const { data: settings } = await sb.from("system_settings").select("key, value").in("key", ["ai_model", "groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key"]);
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

  // Grade do Admin (aba IA): caso de uso "Documentos / Análise Extensa".
  const route = await resolveAiRoute(sb, "docs", s.ai_model || DEFAULT_MODEL);
  const routeMaxTokens = route.maxTokens;

  // Se a rota definir um modelo Groq, tenta ele primeiro
  if (route.provider === "groq" && s.groq_api_key && route.model) {
    if (!modelsToTry.find(m => m.model_id === route.model)) {
      modelsToTry.unshift({ model_id: route.model, provider: 'groq' });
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
    body: JSON.stringify({ model: DEFAULT_MODEL, messages, max_tokens: routeMaxTokens }),
  });
}


const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function extractJson(raw: string): any {
  // remove blocos de raciocínio (<think>...</think>) e markdown
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/gi, "")
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("No JSON found");
  cleaned = cleaned.substring(start, end + 1);

  try {
    return JSON.parse(cleaned);
  } catch {
    const fixed = cleaned
      .replace(/,\s*}/g, "}")
      .replace(/,\s*]/g, "]")
      .replace(/[\x00-\x1F\x7F]/g, " ");
    return JSON.parse(fixed);
  }
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { sku, descricao, ipiPercent, valorVista, valorPrazo, condicao } = await req.json();

    const url = Deno.env.get("SUPABASE_URL")!;
    const key_role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, key_role);
    const { data: promptData } = await sb.from("system_settings").select("value").eq("key", "prompt_fiscal_sim").maybeSingle();

    const valor = condicao === "vista" ? valorVista : valorPrazo;
    const ipiDec = ipiPercent / 100;

    // Server-side precise calculation
    const precoSemIpi = +(valor / (1 + ipiDec)).toFixed(2);
    const valorIpiAtual = +(valor - precoSemIpi).toFixed(2);

    const systemPrompt = promptData?.value || `Você é um especialista em classificação NCM e tributação brasileira (IPI e II).

OBJETIVO: Analisar se o NCM atual do produto está correto. Se não estiver, ou se existir um NCM alternativo com menor carga de IPI e/ou II (Imposto de Importação), sugeri-lo com análise de risco.

REGRAS:
1. VALIDAÇÃO DO NCM ATUAL:
   - Verifique se o NCM informado é tecnicamente correto para o produto descrito
   - Use a NESH (Notas Explicativas do Sistema Harmonizado) como referência
   - Se estiver correto E não houver alternativa melhor, informe isso claramente

2. SUGESTÃO DE NCM ALTERNATIVO (se aplicável):
   - Só sugira um NCM diferente se for TECNICAMENTE DEFENSÁVEL
   - O NCM sugerido deve ter menor alíquota de IPI e/ou II
   - Justifique com base na NESH e TIPI

3. ANÁLISE DE RISCO:
   - BAIXO: O NCM sugerido é perfeitamente aplicável, defensável na NESH
   - MEDIO: Existe interpretação possível mas pode gerar questionamento da RFB
   - ALTO: A reclassificação é agressiva e pode gerar autuação fiscal
   - Sempre mencione multas aplicáveis (Art. 725 Dec. 6759/09) se risco MEDIO/ALTO

DADOS JÁ CALCULADOS PELO SISTEMA (use estes valores exatos, NÃO recalcule):
- Preço com IPI: R$ ${valor}
- IPI atual: ${ipiPercent}%
- Preço sem IPI: R$ ${precoSemIpi}
- IPI embutido: R$ ${valorIpiAtual}

IMPORTANTE: Responda APENAS com JSON válido, sem markdown:
{
  "ncm_atual": "string (8 dígitos com pontuação ex: 9403.20.00)",
  "ncm_atual_correto": true ou false,
  "ncm_atual_observacao": "string - se o NCM atual está correto ou não e por quê",
  "ipi_atual_percent": ${ipiPercent},
  "ii_atual_percent": number (alíquota do Imposto de Importação do NCM atual conforme TEC),
  "valor_ipi_atual": ${valorIpiAtual},
  "preco_sem_ipi": ${precoSemIpi},
  "ncm_sugerido": "string ou null (se não houver alternativa melhor, null)",
  "ncm_sugerido_descricao": "string - descrição do NCM sugerido na TIPI",
  "ipi_sugerido_percent": number,
  "ii_sugerido_percent": number (alíquota II do NCM sugerido),
  "valor_ipi_sugerido": number (IPI que seria com o novo NCM, calculado como: ${precoSemIpi} * ipi_sugerido / 100),
  "economia_ipi_unidade": number (diferença: ${valorIpiAtual} - valor_ipi_sugerido),
  "economia_ii_unidade": number (economia estimada de II por unidade, 0 se não importado),
  "economia_total_unidade": number (soma das economias),
  "justificativa": "string - explicação técnica com referências NESH/TIPI",
  "risco": "BAIXO" | "MEDIO" | "ALTO",
  "risco_detalhe": "string - análise detalhada do risco de reclassificação"
}`;

    const userPrompt = `Produto: ${descricao}
SKU: ${sku}
NCM atual com IPI de: ${ipiPercent}%
Preço ${condicao === "vista" ? "à vista" : "a prazo"}: R$ ${valor}

Analise se o NCM atual está correto. Se existir um NCM alternativo com menor IPI e/ou II, sugira com análise de risco.`;

    const messages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: `${userPrompt}\n\nResponda SOMENTE com o objeto JSON final, sem raciocínio, sem tags <think>, sem markdown.` },
    ];

    const response = await executeLLMTask(sb, 'deep_reasoning', messages);



    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limit excedido. Tente novamente em alguns segundos." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ 
          error: "Créditos de IA insuficientes no workspace.",
          ncm_atual: "Erro",
          ncm_atual_correto: false,
          ncm_atual_observacao: "O sistema de IA está sem créditos. Por favor, recarregue os créditos no painel Next ou configure uma chave de API própria (Groq/OpenAI) no painel Admin.",
          justificativa: "Não foi possível realizar a análise técnica automática por falta de créditos de IA.",
          risco: "ALTO",
          risco_detalhe: "Sem créditos de IA para validar a operação."
        }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      return new Response(JSON.stringify({
        error: `Serviço de IA indisponível (HTTP ${response.status}). Verifique as configurações de API no painel Admin.`,
        ncm_atual: null,
        ncm_atual_correto: false,
        ncm_atual_observacao: "Falha na chamada ao serviço de IA.",
        justificativa: t.substring(0, 500),
        risco: "ALTO",
        risco_detalhe: "Não foi possível realizar a análise.",
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const data = await response.json();
    let content = data.choices?.[0]?.message?.content || "";
    if (!content && data.choices?.[0]?.message?.reasoning) {
      content = data.choices[0].message.reasoning;
    }

    let parsed;
    try {
      parsed = extractJson(content);
    } catch {
      console.error("Failed to parse AI response:", String(content).substring(0, 1000));
      throw new Error("AI retornou formato inválido");
    }

    // Override with server-calculated values to ensure precision
    parsed.ipi_atual_percent = ipiPercent;
    parsed.valor_ipi_atual = valorIpiAtual;
    parsed.preco_sem_ipi = precoSemIpi;
    if (parsed.ipi_sugerido_percent != null && parsed.ncm_sugerido) {
      parsed.valor_ipi_sugerido = +(precoSemIpi * parsed.ipi_sugerido_percent / 100).toFixed(2);
      parsed.economia_ipi_unidade = +(valorIpiAtual - parsed.valor_ipi_sugerido).toFixed(2);
      parsed.economia_total_unidade = +(parsed.economia_ipi_unidade + (parsed.economia_ii_unidade || 0)).toFixed(2);
    }

    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("simulate-ipi error:", e);
    const msg = e instanceof Error ? e.message : "Unknown error";
    return new Response(JSON.stringify({
      error: msg,
      ncm_atual: null,
      ncm_atual_correto: false,
      ncm_atual_observacao: "Ocorreu um erro interno. Tente novamente.",
      justificativa: "",
      risco: "ALTO",
      risco_detalhe: "Erro interno no processamento.",
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
}));
