import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { findHumanHandoffRequest, parseChatbotDecision } from "../_shared/whatsapp-chatbot.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" },
});

type TestMessage = { role: "user" | "assistant"; content: string };

const guardedHandler = withAuth("admin", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);

  try {
    const body = await req.json();
    const message = String(body?.message || "").trim().slice(0, 2000);
    const systemPrompt = String(body?.system_prompt || "").trim().slice(0, 6000);
    const history = (Array.isArray(body?.history) ? body.history : [])
      .slice(-12)
      .map((item: TestMessage) => ({
        role: item?.role === "assistant" ? "assistant" : "user",
        content: String(item?.content || "").trim().slice(0, 2000),
      }))
      .filter((item: TestMessage) => item.content);

    if (!message) return json({ error: "Escreva uma mensagem para testar." }, 400);

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    if (!serviceKey || !supabaseUrl) return json({ error: "Serviço de IA não está configurado." }, 503);

    // Leitura apenas da configuração da rota de IA. Nenhuma conversa, mensagem,
    // carrinho, pedido, inbox ou execução do chatbot é criada ou alterada.
    const sb = createClient(supabaseUrl, serviceKey);
    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) return json({ error: "Não existe uma chave de IA disponível na rota de texto." }, 503);

    const system = [
      "És o assistente virtual de atendimento da empresa. Responde em português do Brasil, de forma natural, clara e curta.",
      "Estás num SIMULADOR ISOLADO. Não tens acesso a clientes, pedidos, catálogo, stock, carrinhos ou sistemas externos.",
      "Nunca afirmes que enviaste mensagens, consultaste produtos, alteraste dados, criaste pedidos ou realizaste pagamentos.",
      "Se o cliente pedir uma ação real, explica que este ambiente é apenas de teste.",
      "Se houver reclamação, pedido de cancelamento, reembolso, negociação ou pedido para falar com uma pessoa, marca handoff=true.",
      "Se não tiveres informação suficiente, faz uma pergunta objetiva. Nunca inventes preços, stock, prazos, políticas ou dados.",
      "Devolve exclusivamente JSON com as chaves reply, handoff, reason, confidence, cart_action, sku e quantity.",
      "cart_action deve ser sempre none e sku deve ser sempre vazio. Este simulador nunca executa compras.",
      systemPrompt,
    ].filter(Boolean).join("\n");

    const messages = [
      { role: "system", content: system },
      ...history,
      { role: "user", content: message },
    ];

    const extractText = (p: any): string => {
      const c = p?.choices?.[0]?.message?.content;
      if (typeof c === "string") return c;
      if (Array.isArray(c)) return c.map((x: any) => (typeof x === "string" ? x : x?.text || "")).join("");
      if (Array.isArray(p?.content)) return p.content.map((x: any) => x?.text || "").join("");
      if (typeof p?.output_text === "string") return p.output_text;
      return "";
    };
    const callAi = async (withJsonMode: boolean) => {
      const res = await fetch(route.apiUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${route.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: route.model,
          max_tokens: Math.max(1500, Math.min(route.maxTokens || 700, 2500)),
          temperature: 0.2,
          ...(withJsonMode ? { response_format: { type: "json_object" } } : {}),
          messages,
        }),
        signal: AbortSignal.timeout(25000),
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    };

    let { res: response, data: payload } = await callAi(true);
    let raw = response.ok ? extractText(payload) : "";
    if (!raw.trim()) {
      // Alguns gateways não aceitam response_format ou devolvem 200 vazio: tenta uma vez sem ele.
      ({ res: response, data: payload } = await callAi(false));
      raw = response.ok ? extractText(payload) : "";
    }
    if (!response.ok) {
      const msg = payload?.error?.message || (typeof payload?.error === "string" ? payload.error : "") || `Serviço de IA indisponível (${response.status}).`;
      return json({ error: `${msg} (modelo ${route.model})` }, 502);
    }
    let decision = parseChatbotDecision(raw);
    if (!decision && raw.trim()) {
      // O modelo respondeu em texto livre (sem JSON): usa o texto como resposta do teste.
      decision = { reply: raw.trim().slice(0, 1200), handoff: false, reason: "Resposta em texto livre (fora do formato JSON).", confidence: 0.5, cartAction: "none", sku: "", quantity: 0 };
    }
    if (!decision) {
      const finish = String(payload?.choices?.[0]?.finish_reason || "desconhecido");
      return json({ error: `A IA devolveu uma resposta vazia (modelo ${route.model}, motivo: ${finish}). Resposta do provedor: ${JSON.stringify(payload).slice(0, 500)}. Confira se o modelo existe na 9Router (Administração → IA).` }, 502);
    }

    const handoffTerm = findHumanHandoffRequest(message);
    const handoff = decision.handoff || Boolean(handoffTerm);
    return json({
      ok: true,
      simulated: true,
      persisted: false,
      sent_to_whatsapp: false,
      model: route.model,
      provider: route.provider,
      reply: decision.reply || "Não foi possível gerar uma resposta.",
      handoff,
      reason: handoffTerm ? "Pedido de atendimento humano identificado." : decision.reason,
      confidence: decision.confidence,
      cart_action: "none",
    });
  } catch (error) {
    console.error("[whatsapp-chatbot-test]", error);
    return json({ error: error instanceof Error ? error.message : "Falha ao executar a simulação." }, 500);
  }
});

// Captura também falhas que ocorram dentro do guard (antes de o handler ser chamado),
// para que o simulador nunca esconda a causa real atrás de um HTTP 500 vazio.
serve(async (req) => {
  try {
    return await guardedHandler(req);
  } catch (error) {
    console.error("[whatsapp-chatbot-test] falha antes do handler:", error);
    return json({
      error: error instanceof Error ? error.message : "Falha de autenticação ou inicialização da função.",
      stage: "guard_or_initialization",
    }, 500);
  }
});
