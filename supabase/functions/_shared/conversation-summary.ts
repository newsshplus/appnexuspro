// Resumo de conversa para nota privada: de onde o lead veio e o que aconteceu. Usa IA; se falhar, monta um resumo simples.
import { buildCandidates, chatWithFailover } from "./ai-providers.ts";

const fmt = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(0, 16).replace("T", " ");

export async function loadTranscript(sb: any, conversationId: string, limit = 40): Promise<{ text: string; count: number; first: string | null; last: string | null }> {
  const { data } = await sb.from("whatsapp_messages").select("direction,content,media_type,created_at,sent_by").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(limit);
  const rows = (data ?? []).reverse();
  const text = rows.map((m: any) => `[${fmt(m.created_at)}] ${m.direction === "in" ? "CLIENTE" : m.sent_by ? "VENDEDOR" : "ROBÔ"}: ${String(m.content || "[" + (m.media_type || "mídia") + "]").slice(0, 400)}`).join("\n");
  return { text, count: rows.length, first: rows[0]?.created_at ?? null, last: rows[rows.length - 1]?.created_at ?? null };
}

export async function customerFacts(sb: any, phone: string): Promise<string> {
  const tail = String(phone || "").replace(/\D/g, "").slice(-8);
  if (tail.length < 8) return "";
  try {
    const { data } = await sb.from("sales_orders").select("numero_pedido,data_pedido,valor_faturavel,is_faturavel").ilike("customer_phone", `%${tail}`).eq("is_faturavel", true).order("data_pedido", { ascending: false }).limit(50);
    const orders = new Map<string, number>();
    for (const r of data ?? []) orders.set(String(r.numero_pedido), (orders.get(String(r.numero_pedido)) || 0) + (Number(r.valor_faturavel) || 0));
    if (!orders.size) return "Cliente novo (sem pedidos faturados no sistema).";
    const total = [...orders.values()].reduce((a, b) => a + b, 0);
    return `Cliente com ${orders.size} pedido(s) faturado(s), total ${total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}, último em ${data?.[0]?.data_pedido ?? "?"}.`;
  } catch (_) { return ""; }
}

export async function summarize(sb: any, opts: { transcript: string; origin: string; facts?: string; purpose: string }): Promise<string> {
  const header = `${opts.origin}${opts.facts ? "\n" + opts.facts : ""}`;
  if (!opts.transcript.trim()) return `${header}\n(Sem mensagens para resumir.)`;
  try {
    const cands = await buildCandidates(sb);
    const res = await chatWithFailover(cands.filter((c) => c.provider !== "x"), {
      messages: [
        { role: "system", content: "Você escreve notas internas curtas para vendedores, em português do Brasil, sem inventar nada além do que está na conversa. Sem saudações, sem markdown pesado." },
        { role: "user", content: `${opts.purpose}\n\nResponda em até 6 linhas curtas, com estes itens (omita o que não houver): Interesse/produtos, O que foi tratado, Objeções ou dúvidas, Combinados e pendências, Tom do cliente.\n\nContexto: ${header}\n\nConversa:\n${opts.transcript.slice(0, 9000)}` },
      ], temperature: 0.2, max_tokens: 500,
    }, 30_000);
    const out = String(res.data?.choices?.[0]?.message?.content || "").trim();
    if (res.ok && out) return `${header}\n\n${out}`.slice(0, 4000);
  } catch (_) { /* cai no resumo simples */ }
  const lastLines = opts.transcript.split("\n").slice(-6).join("\n");
  return `${header}\n\nÚltimas mensagens:\n${lastLines}`.slice(0, 4000);
}

/** Roda em segundo plano quando o runtime permite (não atrasa a resposta ao cliente); senão espera. */
export async function runBackground(task: Promise<unknown>) {
  const rt = (globalThis as any).EdgeRuntime;
  if (typeof rt?.waitUntil === "function") rt.waitUntil(task.catch((e) => console.error("[conversation-summary]", e)));
  else await task.catch((e) => console.error("[conversation-summary]", e));
}

export async function addNote(sb: any, conversationId: string, kind: string, content: string, sourceConversationId: string | null = null, authorId: string | null = null) {
  await sb.from("whatsapp_conversation_notes").insert({ conversation_id: conversationId, kind, content, source_conversation_id: sourceConversationId, author_id: authorId });
}
