import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_MODEL = "google/gemini-2.0-flash";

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

async function loadPromptOverride(key: string): Promise<string | null> {
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const key_role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(url, key_role);
    const { data } = await sb.from("system_settings").select("value").eq("key", key).maybeSingle();
    return data?.value || null;
  } catch {
    return null;
  }
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { sellers, nicho, feedProducts } = await req.json();

    const isNicheOnly = !sellers || sellers.length === 0;

    let systemPrompt: string;
    let userPrompt: string;

    const customPrompt = await loadPromptOverride("prompt_seller_analysis");

    if (isNicheOnly) {
      if (!nicho || !nicho.trim()) {
        return new Response(JSON.stringify({ error: "Informe o nicho/setor de vendas." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let catalogContext = "";
      if (feedProducts && feedProducts.length > 0) {
        catalogContext = `\n\nProdutos disponíveis no catálogo da empresa (amostra de ${feedProducts.length} itens):\n${JSON.stringify(feedProducts.slice(0, 40), null, 1)}\n\nUse esses produtos reais nas sugestões quando possível.`;
      }

      systemPrompt = customPrompt || `Você é um COACH DE VENDAS especialista em neuro-vendas, gatilhos mentais, prospecção e fechamento.

REGRAS DE FORMATAÇÃO OBRIGATÓRIAS:
- NUNCA use tabelas markdown (com | e ---). PROIBIDO.
- Use emojis abundantemente (🔥 💰 🏆 📈 ⚡ 💪 🎯 📞 💬 📧 🏪).
- Use **negrito** para frases-chave e destaques.
- SEPARE cada seção principal com uma linha horizontal: ---
- Cada canal de abordagem DEVE ter sua PRÓPRIA seção claramente separada com --- antes e depois.
- Use títulos ## para seções e ### para sub-seções.
- Bullet points curtos e diretos. Máximo 3-4 linhas por ponto.
- Deixe espaço visual entre seções para facilitar a leitura.

ESTRUTURA OBRIGATÓRIA DO GUIA:

---

## 🎯 Panorama do Nicho "${nicho}"
- O que está em alta neste setor AGORA (tendências atuais)
- 3 dores principais dos clientes deste nicho
- 3 desejos/ambições que motivam a compra
- Perfil do comprador ideal (quem decide, quem influencia)

---

## 🏆 TOP 5 Argumentos de Venda para "${nicho}"
- 5 argumentos matadores com frase pronta para cada um
- Para cada argumento: POR QUE funciona + frase exata para usar

---

## 📞 ABORDAGEM POR TELEFONE

### Roteiro Completo de Ligação:
- **Abertura com Rapport** (2 frases): Conexão imediata citando algo do nicho
- **3 Perguntas de Qualificação**: Perguntas que fazem o cliente visualizar o PROBLEMA
- **Proposta de Valor** (3 frases): Prova social + autoridade + benefício tangível
- **Contorno de Objeções ao telefone** (4 objeções com frase exata):
  - "Já tenho fornecedor" → contorno
  - "Está caro" → contorno
  - "Preciso pensar" → contorno
  - "Me manda por e-mail" → contorno
- **Fechamento com Urgência** (2 frases): Escassez + ação imediata

---

## 💬 ABORDAGEM POR WHATSAPP

### 3 Modelos de Mensagem Persuasiva:

**Mensagem 1 — CURIOSIDADE:**
- Gere interesse sem vender diretamente. Máx 4 linhas.

**Mensagem 2 — PROVA SOCIAL:**
- Resultados de clientes do nicho + produtos. Máx 5 linhas.

**Mensagem 3 — ESCASSEZ + URGÊNCIA:**
- Senso de perda com prazo. Máx 4 linhas.

### Follow-up WhatsApp (para quem não respondeu):
- Mensagem de reativação (3 linhas)
- Mensagem de despedida com porta aberta (2 linhas)

---

## 📧 ABORDAGEM POR E-MAIL

### E-mail 1 — Prospecção Fria:
- **Assunto:** (máx 50 chars, com gatilho de curiosidade)
- **Corpo:** DOR do nicho → SOLUÇÃO com prova social → CTA urgente (máx 10 linhas)

### E-mail 2 — Follow-up (3 dias depois):
- **Assunto:** (máx 50 chars)
- **Corpo:** Reforço com novo ângulo + dado relevante (máx 8 linhas)

---

## 🏪 ABORDAGEM PRESENCIAL (NA LOJA)

### Recepção do Cliente:
- 2 frases de abertura que geram confiança imediata
- Linguagem corporal: 3 dicas práticas

### Técnica de Venda Presencial:
- 3 perguntas de descoberta
- Como apresentar o produto com storytelling (roteiro de 4 passos)
- Técnica de upsell/cross-sell para o nicho

### Contorno de Objeções Presenciais:
- "Vou dar uma olhada" → contorno
- "Vou pensar e volto" → contorno
- "Achei caro" → contorno
- "Vi mais barato na internet" → contorno

---

## 🧠 GATILHOS MENTAIS PARA "${nicho}"

### 5 Gatilhos com Frase Pronta:
- **Reciprocidade:** frase pronta
- **Prova Social:** frase pronta
- **Autoridade:** frase pronta
- **Escassez:** frase pronta
- **Compromisso:** frase pronta

---

## 💡 DICAS EXTRAS DO COACH
- 3 erros fatais que vendedores cometem neste nicho
- O que diferencia o vendedor TOP do vendedor mediano neste setor`;

      userPrompt = `Gere o guia completo de vendas para o nicho: "${nicho}".${catalogContext}

IMPORTANTE: Cada seção de canal (Telefone, WhatsApp, E-mail, Presencial) deve ser BEM SEPARADA visualmente com --- e ter conteúdo independente e completo.`;

    } else {
      let nichoContext = "";
      if (nicho) {
        nichoContext = `\n\nO SETOR/NICHO de vendas informado pelo consultor é: "${nicho}".`;
        if (feedProducts && feedProducts.length > 0) {
          nichoContext += `\n\nProdutos disponíveis no catálogo (amostra de ${feedProducts.length} itens):\n${JSON.stringify(feedProducts.slice(0, 40), null, 1)}`;
        }
        nichoContext += `\n\nCom base nesse setor, INCLUA OBRIGATORIAMENTE estas seções extras separadas por --- após a análise de cada vendedor:

---

## 🎯 TOP 5 Produtos para o Nicho "${nicho}"
- Nome, preço e 1 frase do porquê é ideal para este nicho
- 2 sugestões de combos/kits com argumento de venda

---

## 📞 Script Telefônico Persuasivo para "${nicho}"
- **Abertura com Rapport** (2 frases)
- **3 Perguntas de Qualificação**
- **Proposta de Valor** (3 frases)
- **Contorno de Objeções** (4 objeções com frase exata)
- **Fechamento com Urgência** (2 frases)

---

## 💬 WhatsApp (3 Modelos Persuasivos)
- Msg 1 (CURIOSIDADE): Máx 4 linhas.
- Msg 2 (PROVA SOCIAL): Máx 5 linhas.
- Msg 3 (ESCASSEZ + URGÊNCIA): Máx 4 linhas.

---

## 🧠 Neuro-vendas & Objeções
### 5 Gatilhos Mentais:
- Reciprocidade, Prova Social, Autoridade, Escassez, Compromisso — cada um com frase-chave pronta

### 5 Objeções com Contorno:
- Para cada: frase do cliente, por que diz isso e resposta persuasiva`;
      }

      systemPrompt = customPrompt || `Você é um COACH DE VENDAS especialista em neuro-vendas, gatilhos mentais, prospecção e fechamento. Seu objetivo é AJUDAR o vendedor a VENDER MAIS.

REGRAS DE FORMATAÇÃO:
- NUNCA use tabelas markdown (com | e ---). PROIBIDO.
- Seja DIRETO e PRÁTICO. Cada dica deve ser acionável AGORA.
- Use emojis abundantemente (🔥 💰 🏆 📈 ⚡ 💪 🎯 📞 💬).
- Use **negrito** para valores, nomes e frases-chave.
- Use separadores --- entre cada seção principal.
- Formato: títulos ## e ### com bullet points curtos.

IMPORTANTE: Cada entrada nos dados = vendedor + canal ESPECÍFICO com meta individual. NUNCA some canais diferentes.

Para CADA vendedor + canal, analise:

---

## 📊 Diagnóstico Rápido
- Canal/plataforma, Realizado vs Meta, % atingido
- Valor que FALTA e quantas vendas equivale (ticket médio)
- Projeção: pelo ritmo atual, atinge ou não?

---

## 💪 Motivação & Incentivos
- Frases motivacionais diretas e pessoais
- "Faltam apenas R$ X — isso são Y vendas!"

---

## ⚡ Ações Imediatas
- 3 técnicas de gatilho mental prontas para usar AGORA
- 2 scripts de WhatsApp para enviar HOJE
- 1 técnica de ligação rápida

---

## 🏆 Para quem já bateu a meta
- Parabenização efusiva
- Desafio de recorde pessoal${nichoContext}`;

      userPrompt = `Dados dos vendedores no período:\n${JSON.stringify(sellers, null, 2)}`;
    }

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
      return new Response(JSON.stringify({ error: "Erro no serviço de IA" }), { status: 500, headers: corsHeaders });
    }

    return new Response(response.body, { headers: { ...corsHeaders, "Content-Type": "text/event-stream" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), { status: 500, headers: corsHeaders });
  }
});
