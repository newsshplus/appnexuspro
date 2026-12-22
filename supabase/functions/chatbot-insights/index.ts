import { withAuth } from "../_shared/guard.ts";
// Painel do robô: por que passou para uma pessoa, o que os clientes procuraram e ele não achou, e quantos avisos enviou.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { FAQ_KEY, FAQ_MAX, matchFaq, scrub, type Faq } from "../_shared/bot-knowledge.ts";
import { readJson, saveJson } from "../_shared/setting-lock.ts";
import { MISSING } from "../_shared/bot-help.ts";
import { groupReasons } from "../_shared/chatbot-insights.ts";
import { CART_NOTICE_MARK, isPlaceholder, searchableText, withoutAdBlock } from "../_shared/chatbot-flow.ts";
import { ORDER_NOTICE_MARK } from "../_shared/order-status.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Perguntas que o robô passou adiante por não saber, com o que a equipe respondeu depois. */
async function toTeach(sb: any, faq: Faq[]) {
  const { data: runs } = await sb.from("whatsapp_bot_runs").select("inbound_message_id, conversation_id, handoff_reason, created_at").eq("status", "handoff")
    .gte("created_at", new Date(Date.now() - 30 * 86400_000).toISOString()).order("created_at", { ascending: false }).limit(300);
  // Dado da loja que o cliente pediu e ninguém cadastrou: vem primeiro, um de cada assunto.
  const { data: facts } = await sb.from("whatsapp_bot_runs").select("inbound_message_id, conversation_id, handoff_reason, created_at").eq("status", "sent").like("handoff_reason", `${MISSING}%`)
    .gte("created_at", new Date(Date.now() - 30 * 86400_000).toISOString()).order("created_at", { ascending: false }).limit(100);
  const firstOf = (facts || []).filter((r: any, i: number, all: any[]) => all.findIndex((x) => x.handoff_reason === r.handoff_reason) === i);
  const unsure = firstOf.concat((runs || []).filter((r: any) => ["Robô sem certeza da resposta", "Outros assuntos"].includes(groupReasons([r.handoff_reason])[0].label) && !/^LIGAR AGORA|^Lista grande/i.test(r.handoff_reason || ""))).slice(0, 40);
  const { data: asked } = !unsure.length ? { data: [] } : await sb.from("whatsapp_messages").select("id, content").in("id", unsure.map((r: any) => r.inbound_message_id));
  const out: { q: string; a: string; reason: string }[] = [];
  for (const r of unsure) {
    const q = scrub(searchableText(withoutAdBlock(String((asked || []).find((m: any) => m.id === r.inbound_message_id)?.content || "")))).slice(0, 200);
    if (q.split(/\s+/).length < 3 || isPlaceholder(q) || out.some((x) => x.q.toLowerCase() === q.toLowerCase()) || matchFaq(faq, q).sure) continue;
    const { data: reply } = await sb.from("whatsapp_messages").select("content").eq("conversation_id", r.conversation_id).eq("direction", "out").not("sent_by", "is", null)
      .gt("created_at", r.created_at).order("created_at", { ascending: true }).limit(1).maybeSingle();
    out.push({ q, a: scrub(reply?.content).slice(0, 600), reason: String(r.handoff_reason || "").slice(0, 160) });
    if (out.length >= 10) break;
  }
  // Chat do site: a pergunta é a mensagem do cliente logo antes da passagem para uma pessoa.
  try {
    const { data: site } = await sb.from("site_chat_messages").select("id, session_id, meta").eq("role", "assistant").gte("created_at", new Date(Date.now() - 30 * 86400_000).toISOString()).order("id", { ascending: false }).limit(400);
    const lost = (site || []).filter((m: any) => String(m.meta?.reason || "").startsWith(MISSING) || m.meta?.handoff && !m.meta.direct && groupReasons([m.meta.reason])[0]?.label === "Robô sem certeza da resposta").slice(0, 15);
    for (const m of lost) {
      if (out.length >= 14) break;
      const { data: before } = await sb.from("site_chat_messages").select("content").eq("session_id", m.session_id).eq("role", "user").lt("id", m.id).order("id", { ascending: false }).limit(1).maybeSingle();
      const q = scrub(before?.content).slice(0, 200);
      if (q.split(/\s+/).length < 3 || out.some((x) => x.q.toLowerCase() === q.toLowerCase()) || matchFaq(faq, q).sure) continue;
      out.push({ q, a: "", reason: `Chat do site: ${String(m.meta.reason || "").slice(0, 140)}` });
    }
  } catch (e) { console.error("[chatbot-insights] chat do site:", e); }
  return out;
}

serve(withAuth("admin", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({} as any)), { days, action } = body;
  if (action) {
    try {
      let faq = await readJson<Faq[]>(sb, FAQ_KEY, []); // leitura que falha não pode virar lista vazia
      if (action === "faq_save") {
        const id = String(body.id || "") || crypto.randomUUID(), q = String(body.q || "").trim().slice(0, 200), a = String(body.a || "").trim().slice(0, 600);
        if (q.length < 4 || a.length < 2) return json({ error: "Escreva a pergunta e a resposta." }, 400);
        const known = faq.some((f) => f.id === id);
        if (!known && faq.length >= FAQ_MAX) return json({ error: `O limite é de ${FAQ_MAX} respostas. Junte ou apague alguma.` }, 400);
        faq = known ? faq.map((f) => (f.id === id ? { id, q, a } : f)) : [{ id, q, a }, ...faq];
        await saveJson(sb, FAQ_KEY, faq);
      } else if (action === "faq_delete") { faq = faq.filter((f) => f.id !== body.id); await saveJson(sb, FAQ_KEY, faq); }
      return json({ faq, teach: await toTeach(sb, faq) });
    } catch (e) { console.error("[chatbot-insights]", e); return json({ error: e instanceof Error ? e.message : "Falha ao salvar." }, 500); }
  }
  const since = new Date(Date.now() - Math.min(90, Math.max(1, Number(days) || 30)) * 86400_000).toISOString();
  const runs: any[] = [];
  for (let at = 0; at < 10_000; at += 1000) {
    const { data, error } = await sb.from("whatsapp_bot_runs").select("status, handoff_reason, error_message, inbound_message_id, created_at").gte("created_at", since).order("created_at", { ascending: false }).range(at, at + 999);
    if (error) return json({ error: error.message }, 500);
    runs.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  const missed = runs.filter((r) => /n[aã]o localizado|n[aã]o encontrado|nenhum produto|cat[aá]logo/i.test(r.handoff_reason || "")).slice(0, 60);
  const { data: msgs } = missed.length ? await sb.from("whatsapp_messages").select("id, content").in("id", missed.map((r) => r.inbound_message_id)) : { data: [] };
  const notFound = [...new Set((msgs || []).map((m: any) => searchableText(withoutAdBlock(String(m.content || ""))).trim().slice(0, 120)).filter((t: string) => t.length > 3))].slice(0, 15);
  const count = async (mark: string) => (await sb.from("whatsapp_messages").select("id", { count: "exact", head: true }).eq("direction", "out").like("content", `${mark}%`).gte("created_at", since)).count || 0;
  const [orders, carts] = await Promise.all([count(ORDER_NOTICE_MARK), count(CART_NOTICE_MARK)]);
  const by = (s: string) => runs.filter((r) => r.status === s).length;
  return json({ answered: by("sent"), handoffs: by("handoff"), failed: by("failed"), reasons: groupReasons(runs.filter((r) => r.status === "handoff").map((r) => r.handoff_reason)), last_error: runs.find((r) => r.status === "failed")?.error_message || null, not_found: notFound, order_notices: orders, cart_notices: carts });
}));
