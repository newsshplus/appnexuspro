import { withAuth } from "../_shared/guard.ts";
// "Gerar resumo": cria uma nota privada com o resumo da conversa (IA). A leitura da conversa usa a sessão de quem pediu.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { addNote, coach, customerFacts, loadTranscript, summarize } from "../_shared/conversation-summary.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const url = Deno.env.get("SUPABASE_URL")!;
  const body = await req.json().catch(() => ({}));
  const conversationId = String(body?.conversation_id || "");
  if (!conversationId) return json({ error: "conversation_id é obrigatório." }, 400);
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: conv } = await asUser.from("whatsapp_conversations").select("id,contact_phone,contact_name,inbox_id").eq("id", conversationId).maybeSingle();
  if (!conv) return json({ error: "Conversa não encontrada ou sem permissão." }, 404);
  const { data: u } = await asUser.auth.getUser();
  const sb = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const t = await loadTranscript(sb, conv.id, 60);
  if (body?.mode === "coach") {
    // Só aparece na tela de quem pediu: não vira nota nem fica guardado.
    if (!/\] (VENDEDOR|ROBÔ): /.test(t.text)) return json({ error: "Ainda não há resposta da empresa para avaliar." }, 200);
    const coaching = await coach(sb, t.text).catch((e) => { console.error("[coach]", e); return null; });
    return coaching ? json({ coaching }) : json({ error: "A IA não conseguiu avaliar agora. Tente de novo em instantes." }, 200);
  }
  const note = await summarize(sb, { transcript: t.text, origin: `📝 Resumo gerado em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} (${t.count} mensagem(ns) analisada(s)).`, facts: await customerFacts(sb, conv.contact_phone), purpose: "Resuma esta conversa para a equipe de vendas." });
  await addNote(sb, conv.id, "manual_summary", note, null, u?.user?.id ?? null);
  return json({ ok: true });
}));
