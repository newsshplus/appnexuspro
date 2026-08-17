import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_MODEL = "llama-3.3-70b-versatile";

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
    const { currentPeriod, previousPeriod, periodLabel, nicho, siteUrl, feedProducts } = await req.json();

    // Build niche context block
    let nichoBlock = "";
    if (nicho || siteUrl || feedProducts) {
      nichoBlock = `\n\n## CONTEXTO DE PROSPECÇÃO E ABORDAGEM COMERCIAL\n`;
      if (nicho) nichoBlock += `O consultor indicou o nicho/tipo de cliente: "${nicho}".\n`;
      if (siteUrl) nichoBlock += `Site do cliente para análise: ${siteUrl}\n`;
      if (feedProducts && feedProducts.length > 0) {
        nichoBlock += `\nProdutos disponíveis no catálogo Google Feed (amostra de ${feedProducts.length} itens):\n${JSON.stringify(feedProducts.slice(0, 50), null, 1)}\n`;
      }
      nichoBlock += `\nCom base nesse nicho, INCLUA estas seções EXTRAS no final, cada uma separada por ---. Seja CONCISO e DIRETO:

---

## 🎯 Produtos Ideais para "${nicho || 'informado'}"
- TOP 5 produtos do catálogo mais relevantes para este nicho (nome, preço e 1 frase do porquê)
- 1-2 sugestões de combos/kits

---

## 📞 Script Telefônico Persuasivo
Use técnicas de neuro-vendas e gatilhos mentais em cada etapa:
- **Abertura com Rapport** (2 frases): Gere conexão imediata, cite algo específico do nicho/empresa do cliente para mostrar que pesquisou.
- **3 Perguntas de Qualificação**: Perguntas abertas que façam o cliente visualizar o PROBLEMA atual e sentir a DOR de não resolver.
- **Proposta de Valor com Gatilho** (3 frases): Use prova social ("empresas como X já utilizam..."), autoridade ("somos referência em...") e benefício tangível.
- **Antecipação de Objeções**: Para cada objeção abaixo, dê a frase exata de contorno:
  - "Já tenho fornecedor" → frase de contorno
  - "Está caro" → frase de contorno
  - "Preciso pensar" → frase de contorno
  - "Me manda por e-mail" → frase de contorno
- **Fechamento com Urgência** (2 frases): Use escassez ou exclusividade para criar senso de urgência e direcione para ação imediata.

---

## 💬 WhatsApp (3 Modelos Persuasivos)
Cada mensagem deve usar um gatilho mental diferente:
- Msg 1 (Primeiro contato - Gatilho: CURIOSIDADE): Gere interesse sem vender diretamente. Máx. 4 linhas.
- Msg 2 (Follow-up - Gatilho: PROVA SOCIAL): Cite resultados de outros clientes do nicho + produtos específicos. Máx. 5 linhas.
- Msg 3 (Fechamento - Gatilho: ESCASSEZ + URGÊNCIA): Crie senso de perda iminente com prazo real. Máx. 4 linhas.

---

## 📧 E-mail de Prospecção
- Assunto com gatilho de curiosidade (máx. 50 caracteres)
- Corpo persuasivo (máx. 10 linhas): Abra com a DOR do nicho, apresente a SOLUÇÃO com prova social, e feche com CTA claro e urgente.

---

## 🧠 Neuro-vendas & Contorno de Objeções
### Gatilhos Mentais (5 gatilhos):
- Para cada gatilho: nome, explicação em 1 frase e frase-chave pronta para uso
- Use: Reciprocidade, Prova Social, Autoridade, Escassez e Compromisso/Coerência

### Objeções Comuns (5 objeções com contorno):
- Para cada objeção: a frase do cliente, por que ele diz isso (1 frase) e a resposta persuasiva do consultor (2-3 frases usando neuro-vendas)
- Objeções obrigatórias: "Já tenho fornecedor", "Está caro", "Preciso pensar", "Me manda por e-mail", "Não tenho interesse agora"

### Postura do Consultor:
- 3 dicas práticas de linguagem corporal/tom de voz para transmitir confiança e autoridade`;
    }

    const systemPrompt = `Você é um analista de vendas experiente e especialista em prospecção de clientes. Analise os dados de vendas e gere um relatório RESUMIDO e OBJETIVO em português brasileiro.

REGRAS DE FORMATAÇÃO OBRIGATÓRIAS:
- NUNCA use tabelas markdown (com | e ---). Isto é PROIBIDO.
- Seja CONCISO: cada seção deve ter no máximo 3-5 bullet points com as informações mais relevantes.
- NÃO repita dados entre seções. Cada informação aparece UMA vez.
- Use listas curtas com bullet points (- ou •).
- Use **negrito** para valores e nomes importantes.
- Use títulos ## para seções principais e ### para subseções.
- Use emojis para indicadores visuais (📈 📉 ✅ ⚠️ 🔥 💰 🏆).
- Para comparações use: "**R$ X** → **R$ Y** (📈 +Z%)"
- Valores monetários em R$ formato brasileiro.
- Use separadores --- entre cada seção principal para facilitar a leitura.

REGRA DE COMPARAÇÃO:
- Compare EXCLUSIVAMENTE com os dados de "previousPeriod" fornecidos.
- NÃO invente períodos. Se um vendedor tem R$ 0,00 no período anterior, indique "⚠️ Sem histórico anterior" sem variação %.
- Só marque como destaque positivo vendedores com crescimento REAL (valor anterior > 0).

O relatório deve conter EXATAMENTE estas seções, cada uma SEPARADA por ---:

## 📊 Resumo Executivo
- Faturamento, cancelamentos, devoluções, ticket médio (máx. 4 linhas)
- Variação % vs período anterior em cada métrica

---

## 💳 Formas de Pagamento
- TOP 5 formas com valor e % participação (agrupar as menores em "Outros")

---

## 🏪 Canais de Venda
- Cada canal com valor e % participação

---

## 👥 Ranking de Vendedores
- Lista ordenada por faturamento com variação % vs período anterior
- Destaque apenas o TOP performer e quem precisa de atenção

---

## ⚠️ Pontos de Atenção
- Máximo 3 pontos críticos que exigem ação imediata

---

## ✅ Recomendações
- 3 ações práticas e objetivas baseadas nos dados

IMPORTANTE: Mantenha o relatório ENXUTO. Prefira dados objetivos a explicações longas.`;

    const userPrompt = `Analise os seguintes dados de vendas para o período: ${periodLabel}

## Dados do Período Atual:
${JSON.stringify(currentPeriod, null, 2)}

## Dados do Período de Comparação Selecionado:
${JSON.stringify(previousPeriod, null, 2)}
${nichoBlock}

Gere uma análise completa comparando os dois períodos.${nicho || siteUrl ? " Inclua OBRIGATORIAMENTE as seções de prospecção e abordagem comercial solicitadas." : ""}`;

    const aiConfig = await getAiConfig();
    if (!aiConfig.apiKey) throw new Error("API key de IA não configurada");

    const callAi = (model: string) => fetch(aiConfig.apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${aiConfig.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        stream: true,
        max_tokens: 4000,
      }),
    });

    let response = await callAi(aiConfig.model);

    // Modelo configurado inexistente/sem acesso -> usa o modelo padrão suportado
    if ((response.status === 404 || response.status === 400) && aiConfig.model !== DEFAULT_MODEL) {
      const detail = await response.text();
      console.warn(`Modelo "${aiConfig.model}" indisponível (${response.status}): ${detail.slice(0, 200)}. Usando ${DEFAULT_MODEL}.`);
      response = await callAi(DEFAULT_MODEL);
    }

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições excedido, tente novamente em alguns minutos." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Créditos insuficientes. Adicione créditos ao seu workspace." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      return new Response(JSON.stringify({ error: "Erro no serviço de IA" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("analyze-sales error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});