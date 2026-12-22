import { withAuth } from "../_shared/guard.ts";
// Painel do robô: por que passou para uma pessoa, o que os clientes procuraram e ele não achou, e quantos avisos enviou.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { groupReasons } from "../_shared/chatbot-insights.ts";
import { CART_NOTICE_MARK, searchableText, withoutAdBlock } from "../_shared/chatbot-flow.ts";
import { ORDER_NOTICE_MARK } from "../_shared/order-status.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("admin", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { days } = await req.json().catch(() => ({}));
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
