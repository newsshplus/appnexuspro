import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// AI product knowledge — senior salesperson briefing for a single product
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) {
      return new Response(JSON.stringify({ error: "LOVABLE_API_KEY not set" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const body = await req.json().catch(() => ({}));
    const { sku, title, description, longDescription, brand, price, question } = body || {};
    if (!title && !description && !sku) {
      return new Response(JSON.stringify({ error: "informe pelo menos sku, título ou descrição" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const system = `Você é um VENDEDOR SÊNIOR de ferramentas e equipamentos, top performer da empresa, que bate +200% da meta todo mês. Sua missão: dar ao vendedor que está atendendo o cliente uma "cola" pronta, decisiva, humanizada e baseada APENAS no que o produto realmente é. Nunca invente especificação técnica que não esteja nas informações fornecidas — se faltar, diga "verificar na ficha técnica do fabricante". Responda em português do Brasil, tom consultivo de quem domina o produto, sem enrolação corporativa.`;

    const userPrompt = `PRODUTO ANALISADO
SKU: ${sku || "—"}
Marca: ${brand || "—"}
Preço: ${price ? `R$ ${price}` : "—"}
Título: ${title || "—"}
Descrição: ${description || "—"}
${longDescription ? `Descrição longa: ${longDescription}` : ""}

${question ? `PERGUNTA ESPECÍFICA DO VENDEDOR: ${question}\nResponda essa pergunta de forma direta, depois complemente com o briefing abaixo.\n` : ""}
Monte um briefing de venda no formato exato abaixo, usando markdown. Seja objetivo, frases curtas, sem encher linguiça.

## 🎯 O que é, em uma frase
(uma frase humanizada que qualquer cliente entende)

## 🛠️ Para que serve (aplicações reais)
- 3 a 5 bullets de aplicações concretas

## ✅ Como usar (passo a passo rápido)
- passos numerados que o vendedor pode falar ao cliente

## 💡 Principais informações que vendem
- 3 a 5 diferenciais/atributos que pesam na decisão (extraídos do título/descrição)

## 🧨 Objeções comuns e como reverter (estilo top vendedor)
Liste 4 objeções comuns nesse tipo de produto. Para cada uma:
- **Objeção:** "fala típica do cliente"
- **Resposta vencedora:** réplica humanizada, decisiva, focada em valor (não em preço)

## 🏁 Frase de fechamento pronta
Uma frase de fechamento natural e firme que o vendedor pode usar para pedir a venda.

Regras:
- NUNCA escreva "como um vendedor experiente diria…" — apenas FALE como ele.
- Nada de tabelas. Nada de disclaimers genéricos. Nada de "como IA, eu…".
- Se a informação for insuficiente para um item, escreva "verificar ficha técnica" naquele bullet específico, mas entregue o resto do briefing completo.`;

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${LOVABLE_API_KEY}`,
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: system },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const txt = await res.text();
      return new Response(JSON.stringify({ error: `AI gateway ${res.status}: ${txt}` }), { status: res.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content || "";
    return new Response(JSON.stringify({ content }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
}));
