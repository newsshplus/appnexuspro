import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Sugere respostas para o vendedor na caixa de entrada do WhatsApp, com contexto do cliente
// (carrinhos abertos, propostas do PDV e compras recentes).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveAiRoute } from "../_shared/ai-route.ts";
import { getRequestUser } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const brl = (v: unknown) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function parseSuggestions(text: string): { tone: string; text: string }[] {
  const clean = text.replace(/```json|```/g, "").trim();
  try {
    const start = clean.indexOf("["), end = clean.lastIndexOf("]");
    const arr = JSON.parse(clean.slice(start, end + 1));
    return arr.map((x: any) => ({ tone: String(x.tone || x.tipo || "sugestão"), text: String(x.text || x.texto || x.message || "").trim() })).filter((x: any) => x.text).slice(0, 3);
  } catch {
    return clean.split(/\n{2,}|\n-\s+|\n\d+[.)]\s+/).map((t) => t.trim()).filter((t) => t.length > 8).slice(0, 3).map((t, i) => ({ tone: ["curta", "consultiva", "fechamento"][i] || "sugestão", text: t }));
  }
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await getRequestUser(req);
    if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);

    const { conversation_id } = await req.json();
    if (!conversation_id) return json({ error: "conversation_id é obrigatório" }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: conv } = await sb.from("whatsapp_conversations").select("*").eq("id", conversation_id).maybeSingle();
    if (!conv) return json({ error: "Conversa não encontrada" }, 404);

    const { data: adminRow } = await sb.from("user_roles").select("user_id").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    if (!adminRow) {
      const { data: perm } = await sb.from("whatsapp_inbox_permissions").select("can_read").eq("inbox_id", conv.inbox_id).eq("user_id", user.id).maybeSingle();
      if (!perm || perm.can_read === false) return json({ error: "Sem acesso a esta caixa" }, 403);
    }

    const { data: msgsDesc } = await sb.from("whatsapp_messages").select("direction, content, media_type, created_at")
      .eq("conversation_id", conversation_id).order("created_at", { ascending: false }).limit(20);
    const msgs = (msgsDesc || []).reverse();
    if (msgs.length === 0) return json({ error: "Conversa sem mensagens" }, 400);
    if (msgs[msgs.length - 1].direction === "out") return json({ suggestions: [], note: "A última mensagem é sua; aguarde o cliente responder." });

    // Contexto comercial do cliente, casando pelos últimos 8 dígitos do telefone.
    const key = String(conv.contact_phone || "").replace(/\D/g, "").slice(-8);
    const [carts, props, sales] = await Promise.all([
      sb.from("abandoned_carts").select("customer_name, total_value, items, updated_at").ilike("phone", `%${key}`).is("recovered_at", null).order("updated_at", { ascending: false }).limit(2),
      sb.from("pdv_orders").select("total_value, status, items, created_at, payment_link").ilike("customer_phone", `%${key}`).order("created_at", { ascending: false }).limit(3),
      sb.from("vw_vendas_produto").select("descricao, valor_total, data_pedido, customer_phone").ilike("customer_phone", `%${key.slice(0, 4)}%${key.slice(4)}%`).order("data_pedido", { ascending: false }).limit(5),
    ]);
    const ctx: string[] = [];
    (carts.data || []).forEach((c: any) => ctx.push(`Carrinho aberto ${brl(c.total_value)}: ${(c.items || []).slice(0, 4).map((i: any) => `${i.qty || 1}x ${i.name}`).join(", ")}`));
    (props.data || []).forEach((p: any) => ctx.push(`Proposta ${p.status} ${brl(p.total_value)} (${(p.items || []).slice(0, 3).map((i: any) => i.name).join(", ")})${p.payment_link ? ` link: ${p.payment_link}` : ""}`));
    (sales.data || []).forEach((s: any) => ctx.push(`Comprou em ${String(s.data_pedido).slice(0, 10)}: ${s.descricao} (${brl(s.valor_total)})`));

    const transcript = msgs.map((m: any) => `${m.direction === "in" ? "CLIENTE" : "VENDEDOR"}: ${m.content || `[${m.media_type || "mídia"}]`}`).join("\n");

    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) return json({ error: "Chave de IA não configurada (Admin > IA)." }, 500);

    const system = `Você é um consultor de vendas experiente de uma empresa brasileira de ferramentas e peças. Escreva respostas de WhatsApp em português do Brasil: naturais, curtas, sem formalidade excessiva, sem inventar preços, prazos, estoque ou condições que não estejam no contexto. Se faltar informação, faça UMA pergunta objetiva. Se o contexto trouxer carrinho/proposta/compras, use isso e, quando fizer sentido, sugira UM item complementar. Nunca prometa desconto.`;
    const user_ = `Nome do cliente: ${conv.contact_name || "não informado"}\n\nContexto comercial:\n${ctx.join("\n") || "(sem histórico encontrado)"}\n\nConversa (mais antiga → mais recente):\n${transcript}\n\nGere 3 respostas para o VENDEDOR enviar agora, respondendo à última mensagem do cliente: uma "curta" (1–2 frases), uma "consultiva" (tira dúvida e avança) e uma "fechamento" (conduz para fechar a venda). Responda SOMENTE com JSON: [{"tone":"curta","text":"..."},{"tone":"consultiva","text":"..."},{"tone":"fechamento","text":"..."}]`;

    const res = await fetch(route.apiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${route.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: route.model, max_tokens: Math.min(route.maxTokens || 800, 900), temperature: 0.6, messages: [{ role: "system", content: system }, { role: "user", content: user_ }] }),
      signal: AbortSignal.timeout(40000),
    });
    if (!res.ok) return json({ error: `Serviço de IA indisponível (${res.status}).` }, 502);
    const data = await res.json();
    const suggestions = parseSuggestions(String(data?.choices?.[0]?.message?.content || ""));
    if (suggestions.length === 0) return json({ error: "A IA não devolveu sugestões. Tente de novo." }, 502);
    return json({ suggestions, context_used: ctx.length });
  } catch (e) {
    console.error("[whatsapp-suggest-reply]", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
