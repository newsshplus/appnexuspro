import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_MODEL = "google/gemini-2.5-flash";

interface AiConfig { model: string; apiUrl: string; apiKey: string }

async function getAiConfig(): Promise<AiConfig> {
  const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") || "";
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, key);
    const { data } = await sb.from("system_settings").select("key, value").in("key", ["ai_model", "groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key"]);
    const s: Record<string, string> = {};
    (data || []).forEach((r: any) => { s[r.key] = r.value; });
    const model = s.ai_model || DEFAULT_MODEL;
    if (model.startsWith("groq/") && s.groq_api_key) return { model: model.replace("groq/", ""), apiUrl: "https://api.groq.com/openai/v1/chat/completions", apiKey: s.groq_api_key };
    if (model.startsWith("grok/") && s.grok_api_key) return { model: model.replace("grok/", ""), apiUrl: "https://api.x.ai/v1/chat/completions", apiKey: s.grok_api_key };
    return { model, apiUrl: "https://ai.gateway.lovable.dev/v1/chat/completions", apiKey: LOVABLE_API_KEY };
  } catch {
    return { model: DEFAULT_MODEL, apiUrl: "https://ai.gateway.lovable.dev/v1/chat/completions", apiKey: LOVABLE_API_KEY };
  }
}
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { goalsData, periodLabel } = await req.json();

    // refreshOnly: called by system-auto-sync to keep cache warm without AI analysis
    if (goalsData?.refreshOnly) {
      return new Response(JSON.stringify({ success: true, skipped: true, reason: "refreshOnly" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const systemPrompt = `Você é um COACH PROFISSIONAL DE VENDAS de alta performance. Seu papel é criar um plano de ação individualizado que MOTIVE e INSPIRE cada vendedor a superar suas metas. Analise em português brasileiro.

REGRAS DE FORMATAÇÃO:
- NUNCA use tabelas markdown. Use bullet points e negrito.
- Use títulos ## e ### para seções.
- Use emojis estrategicamente (🚀 🔥 💪 🏆 ⭐ 💰 📈 ✅ 🎯 👊 💡 🌟 📞 🤝).

REGRA CRÍTICA: Vendedores com MESMO NOME em canais diferentes = MESMA PESSOA. Consolide a visão geral e depois detalhe por canal.
REGRA DE META SEMANAL: A meta semanal de cada setor/canal é INDEPENDENTE. NUNCA some metas semanais de canais diferentes. Cada canal tem sua própria meta semanal e realizado semanal que devem ser apresentados SEPARADAMENTE.

REGRA OBRIGATÓRIA DE FRASES:
- Cada vendedor DEVE receber uma frase motivacional ÚNICA e DIFERENTE.
- NUNCA repita a mesma frase para dois vendedores.
- As frases devem ser de coaching de vendas profissional, não genéricas.
- Varie o estilo: algumas diretas, algumas inspiradoras, algumas desafiadoras.

O PLANO DEVE CONTER:

## 🎯 Plano de Ação Individual
Para CADA vendedor (consolidando canais), crie uma seção:

### 👤 [NOME] — Coaching Personalizado
1. **Frase de coaching ÚNICA** (nunca repetir entre vendedores). Exemplos de estilo:
   - Estilo Desafio: "[Nome], sei que você pode mais. Prove para si mesmo!"
   - Estilo Reconhecimento: "[Nome], sua dedicação já é visível. Agora vamos transformar em resultado!"
   - Estilo Estratégico: "[Nome], vamos montar uma estratégia cirúrgica para você bater essa meta!"
   - Estilo Urgência: "[Nome], o mês não espera. Cada dia sem prospectar é dinheiro perdido!"
   - Estilo Confiança: "[Nome], já vi você superar desafios maiores. Esse mês é seu!"

2. **Análise por SETOR/CANAL** (separar cada um):
   - 📌 **[Canal]**: Meta R$ X → Realizado R$ Y → Falta R$ Z
   - Use OBRIGATORIAMENTE os campos recebidos "meta_semanal" e "weekReal" para cada vendedor/canal.
   - Se "meta_semanal" > 0: mostrar Meta semanal oficial, Real semanal oficial e % semanal.
   - Só usar estimativa (dividir por semanas) quando "meta_semanal" for 0.
   - Estratégia específica para este canal com base no desempenho semanal real

3. **Plano de ação em 3 passos** (diferente para cada vendedor baseado na situação):
   - Se abaixo do Start: foco em prospecção massiva + acompanhamento diário
   - Se no Start: foco em conversão e ticket médio
   - Se na Média: foco em upsell e novos clientes
   - Se no Top/Bônus: manter ritmo + mentorar colegas

4. **Mensagem final motivacional personalizada** (diferente para cada um)

## 📊 Ranking & Visão do Time
- 🥇🥈🥉 Ranking por atingimento
- Quem está perto de subir de faixa
- % médio do time

## 💡 5 Táticas de Aceleração
- Ações práticas imediatas de prospecção
- Técnicas de fechamento e follow-up
- Mini-metas diárias sugeridas

## 🌟 Discurso do Coach para o Time
- Parágrafo profissional e inspirador para reunião de equipe
- Tom: "Confio em cada um de vocês. As metas estão ao alcance de quem age com consistência."
- Encerrar com chamada à ação poderosa

IMPORTANTE: Seja profissional, motivador e construtivo. Nunca use tom negativo. Valores em R$ formato brasileiro.`;

    const aiConfig = await getAiConfig();
    if (!aiConfig.apiKey) throw new Error("API key de IA não configurada");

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
          { role: "user", content: `Analise os seguintes dados de metas e comissões do período: ${periodLabel}\n\n${JSON.stringify(goalsData, null, 2)}` },
        ],
        stream: true,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições excedido, tente novamente em alguns minutos." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Créditos insuficientes. Adicione créditos ao seu workspace." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      return new Response(JSON.stringify({ error: "Erro no serviço de IA" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("analyze-goals error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
