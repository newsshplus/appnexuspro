import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { buildCandidates, chatWithFailover } from "../_shared/ai-providers.ts";
import { buildCatalogContext } from "../_shared/whatsapp-catalog-context.ts";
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
    const systemPrompt = String(body?.system_prompt || "").trim().slice(0, 8000);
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
      "Estás num SIMULADOR ISOLADO (somente leitura): não envias mensagens, não gravas conversas, não crias carrinhos nem pedidos. Quando a mensagem for sobre produtos, o sistema fornece o bloco de CATÁLOGO (Magento + feed XML), igual ao do atendimento real; usa só esses dados.",
      "Nunca afirmes que enviaste mensagens, consultaste produtos, alteraste dados, criaste pedidos ou realizaste pagamentos.",
      "Se o cliente pedir uma ação real, explica que este ambiente é apenas de teste.",
      "Se houver reclamação, pedido de cancelamento, reembolso, negociação ou pedido para falar com uma pessoa, marca handoff=true.",
      "Se não tiveres informação suficiente, faz uma pergunta objetiva. Nunca inventes preços, stock, prazos, políticas ou dados.",
      "Devolve exclusivamente JSON com as chaves reply, handoff, reason, confidence, cart_action, sku e quantity.",
      "cart_action deve ser sempre none e sku deve ser sempre vazio. Este simulador nunca executa compras.",
      systemPrompt,
    ].filter(Boolean).join("\n");

    // Mesmo contexto de catálogo do chatbot real (Magento em tempo real + feed XML), apenas leitura.
    const catalog = await buildCatalogContext(sb, message);
    const catalogNote = catalog.asked
      ? `\n\nCATÁLOGO CONSULTADO EM TEMPO REAL:\n${catalog.context || "Nenhum produto correspondente foi confirmado no catálogo (Magento/feed). Não invente produto, preço nem stock; marque handoff=true."}`
      : "";
    const messages = [
      { role: "system", content: system },
      ...history,
      { role: "user", content: `${message}${catalogNote}` },
    ];

    const extractText = (p: any): string => {
      const c = p?.choices?.[0]?.message?.content;
      if (typeof c === "string") return c;
      if (Array.isArray(c)) return c.map((x: any) => (typeof x === "string" ? x : x?.text || "")).join("");
      if (Array.isArray(p?.content)) return p.content.map((x: any) => x?.text || "").join("");
      return "";
    };

    // Modelo da rota primeiro (9Router) e, se falhar ou vier vazio, os demais provedores (Groq com chaves em rodízio aleatório).
    const candidates = await buildCandidates(sb, `${route.provider}/${route.model}`);
    const maxTokens = Math.max(1500, Math.min(route.maxTokens || 700, 2500));
    let raw = "";
    let usedLabel = `${route.provider}/${route.model}`;
    const errors: string[] = [];
    for (const jsonMode of [true, false]) {
      const result = await chatWithFailover(
        candidates,
        { max_tokens: maxTokens, temperature: 0.2, ...(jsonMode ? { response_format: { type: "json_object" } } : {}), messages },
        25_000,
      );
      errors.push(...result.errors);
      if (result.ok) {
        raw = extractText(result.data);
        usedLabel = result.used.id;
        if (raw.trim()) break;
        errors.push(`${result.used.name}: resposta vazia`);
      }
    }
    let decision = parseChatbotDecision(raw);
    if (!decision && raw.trim()) {
      // O modelo respondeu em texto livre (sem JSON): usa o texto como resposta do teste.
      decision = { reply: raw.trim().slice(0, 1200), handoff: false, reason: "Resposta em texto livre (fora do formato JSON).", confidence: 0.5, cartAction: "none", sku: "", quantity: 0 };
    }
    if (!decision) {
      return json({ error: `Nenhum provedor de IA respondeu. Tentativas: ${errors.slice(-4).join(" | ").slice(0, 700)}` }, 502);
    }

    const handoffTerm = findHumanHandoffRequest(message);
    const handoff = decision.handoff || Boolean(handoffTerm);
    return json({
      ok: true,
      simulated: true,
      persisted: false,
      sent_to_whatsapp: false,
      model: usedLabel,
      provider: usedLabel.split("/")[0],
      reply: decision.reply || "Não foi possível gerar uma resposta.",
      handoff,
      reason: handoffTerm ? "Pedido de atendimento humano identificado." : decision.reason,
      confidence: decision.confidence,
      cart_action: "none",
      catalog: { asked: catalog.asked, magento_products: catalog.magento.products.length, feed_products: catalog.feed.length },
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
