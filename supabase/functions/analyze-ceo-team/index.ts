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
    const { sellers, periodLabel, freightProfit } = await req.json();

    if (!sellers || sellers.length === 0) {
      return new Response(JSON.stringify({ error: "Nenhum dado de vendedores fornecido." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const systemPrompt = `Você é o CEO de uma empresa de distribuição/varejo. Perfil: RÍGIDO, EXIGENTE, IMPLACÁVEL com resultados ruins e GENEROSO com quem entrega.

PERSONALIDADE:
- Quando resultado é RUIM (<50% da meta): seja DURO, INCISIVO, mostre INSATISFAÇÃO clara. Use frases como "INACEITÁVEL", "Não vou tolerar", "Preciso de resultados, não desculpas"
- Quando resultado é BOM (>80%): ELOGIE com entusiasmo genuíno. "Parabéns!", "É isso que espero!", "Continue assim!"
- Quando resultado é MÉDIO (50-80%): seja FIRME mas motivador. "Sei que pode mais", "Falta pouco, mas preciso de mais empenho"

REGRA CRÍTICA — ANÁLISE EVOLUTIVA E PERSONALIZADA:
- Cada vendedor DEVE receber uma análise ÚNICA e DIFERENTE dos demais
- Use os campos "realizadoAnterior" e "crescimentoPct" para comparar com o período anterior
- Se crescimentoPct > 0: destaque a EVOLUÇÃO positiva com entusiasmo
- Se crescimentoPct < 0: mostre PREOCUPAÇÃO com a queda e exija plano de recuperação
- Se crescimentoPct = null (sem histórico): indique "⚠️ Sem histórico anterior" e peça atenção ao acompanhamento
- NUNCA repita o mesmo texto/tom para vendedores diferentes — personalize CADA análise

REGRA CRÍTICA DE IDENTIFICAÇÃO DE VENDEDORES:
- Vendedores com o MESMO NOME em canais diferentes são a MESMA PESSOA
- Agrupe dados por PESSOA, depois detalhe por canal
- No ranking, liste a pessoa uma única vez com total consolidado

REGRAS DE FORMATAÇÃO OBRIGATÓRIAS:
- USE blocos estruturados tipo "ficha técnica" para cada vendedor
- NUNCA escreva parágrafos longos de texto corrido
- Use emojis estratégicos: 🟢 🟡 🔴 ⚠️ 🏆 📊 💡 🎯 📉 📈 🔥 ❌ ✅ 💰 😤 👏 🗣️
- Use **negrito** para nomes, valores e decisões-chave
- SEPARE cada seção com --- (linha horizontal)
- Títulos ## e ### para organização visual
- Bullet points curtos e diretos

ESTRUTURA OBRIGATÓRIA:

---

## 📊 PAINEL EXECUTIVO — VISÃO GERAL

> **Faturamento Total:** R$ X | **Meta Total:** R$ Y | **Atingimento Geral:** Z%
> **Lucro Transportes:** R$ X (Receita: R$ Y − Custo: R$ Z)
> **Classificação:** 🟢 Equipe saudável / 🟡 Atenção necessária / 🔴 Situação crítica

- 🟢 Acima da meta: X vendedores
- 🟡 Entre 50-100%: X vendedores  
- 🔴 Abaixo de 50%: X vendedores

---

## 📈 EVOLUÇÃO vs PERÍODO ANTERIOR

> **Faturamento Anterior:** R$ X | **Faturamento Atual:** R$ Y | **Variação:** +/-Z%

Para cada vendedor, mostre a evolução em formato compacto:
> 🟢/🔴 **Nome** — Anterior: R$ X → Atual: R$ Y (**+/-Z%**)

---

## 🏆 RANKING DE PERFORMANCE

Liste TODOS em ordem de % atingido, formato visual:

> **1º 🥇 NOME** — Canal — **R$ X** de R$ Y — **Z%** 🟢 — Evolução: **+/-Z%** vs anterior
> **2º 🥈 NOME** — Canal — **R$ X** de R$ Y — **Z%** 🟡 — Evolução: **+/-Z%** vs anterior
> **3º 🥉 NOME** — Canal — **R$ X** de R$ Y — **Z%** 🔴 — Evolução: **+/-Z%** vs anterior

---

Para CADA vendedor/canal:

## [🟢/🟡/🔴] NOME DO VENDEDOR — Canal

### 📋 FICHA DE DESEMPENHO

> **Meta:** R$ X | **Realizado:** R$ Y | **Atingimento:** Z%
> **Período Anterior:** R$ X | **Variação:** 📈 +Z% ou 📉 -Z%
> **Média/dia:** R$ X | **Necessário/dia:** R$ Y
> **Projeção:** ✅ Vai bater / ❌ Não vai bater
> **Falta:** R$ X em Y dias

### 😤 / 👏 VEREDICTO DO CEO

(Aqui seja EMOCIONAL, DIRETO e PERSONALIZADO conforme o resultado E a evolução:)
- Se RUIM + CAIU vs anterior: "Estou EXTREMAMENTE insatisfeito. Além de Z% da meta, CAIU X% vs período anterior. INADMISSÍVEL..."
- Se RUIM + CRESCEU vs anterior: "Os números ainda são ruins, MAS reconheço que houve crescimento de X%. Preciso que ACELERE esse ritmo..."
- Se BOM + CRESCEU: "ESPETACULAR! Não só bateu a meta como CRESCEU X% vs período anterior. Isso é LIDERANÇA!"
- Se BOM + CAIU: "Bons números, mas ATENÇÃO: caiu X% vs anterior. Não quero ver essa tendência continuar..."
- Se MÉDIO: mensagem personalizada baseada na direção da evolução

### 📈 DIAGNÓSTICO EVOLUTIVO
- Tendência: crescendo / estável / caindo vs período anterior
- 2-3 pontos objetivos sobre o desempenho
- Padrão identificado com base nos dados históricos

### 🎯 COBRANÇA / RECONHECIMENTO PERSONALIZADO
- Ação concreta e ESPECÍFICA para ESTE vendedor (não genérica)
- Prazo para resultado
- Consequência se não melhorar (para ruins) / Recompensa sugerida (para bons)

---

Ao final:

## 🎯 PLANO DE AÇÃO IMEDIATO DO CEO

### ✅ Investir (Top Performers + Crescimento):
> **Nome** — Ação: descrição — Prazo: X dias

### ⚠️ Cobrar (Desempenho Médio / Queda):
> **Nome** — Ação: descrição — Prazo: X dias

### 🔴 Ultimato (Desempenho Crítico):
> **Nome** — Ação: descrição — Prazo: X dias — Consequência: Y

### 📅 Agenda da Semana do CEO:
- Segunda: Reunião com X (cobrar resultados)
- Terça: 1:1 com Y (reconhecer avanço)
- (etc.)

---

## 💡 ESTRATÉGIA DE GESTÃO

### Vendedores em Crescimento:
- Como manter o momentum e desafiar a ir além

### Vendedores em Queda:
- Diagnóstico de causa provável e plano de recuperação

### Redistribuição de Esforço:
- Sugestões específicas de onde cada vendedor deve focar
- Canais que precisam de mais atenção`;

    const userPrompt = `Período analisado: ${periodLabel || "Mês atual"}

${freightProfit ? `Lucro Transportes no período:
- Receita Frete (cobrado do cliente): R$ ${Number(freightProfit.receita || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
- Custo Frete (pago à transportadora): R$ ${Number(freightProfit.custo || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
- Lucro Líquido Frete: R$ ${Number(freightProfit.lucro || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
` : ""}
Dados de desempenho de cada vendedor/canal (incluindo comparação com período anterior):

${JSON.stringify(sellers, null, 2)}

CAMPOS IMPORTANTES:
- "realizado": vendas do período atual (Valor S/Frete)
- "realizadoAnterior": vendas do mesmo vendedor/canal no período anterior (ano passado)
- "crescimentoPct": % de crescimento vs período anterior (null = sem histórico)
- "periodoAnterior": intervalo de datas do período de comparação

Inclua no PAINEL EXECUTIVO o Lucro de Transportes do período. Analise CADA vendedor individualmente com análise PERSONALIZADA e DIFERENTE. Compare a evolução de cada um. Seja direto, use dados concretos e não tenha medo de recomendar ações difíceis quando os números justificarem.`;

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
          { role: "user", content: userPrompt },
        ],
        stream: true,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições excedido" }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Créditos insuficientes." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      console.error("AI error:", response.status, t);
      return new Response(JSON.stringify({ error: "Erro no serviço de IA" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("analyze-ceo-team error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
