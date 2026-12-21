import { withAuth } from "../_shared/guard.ts";
// "Continuar pelo número direto": o vendedor, numa conversa da API oficial (Meta), abre a conversa no número direto
// (Evolution) com o aviso de continuidade. A leitura da conversa usa a sessão de quem pediu (respeita as permissões).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { bridgeFor } from "../_shared/channel-bridge.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const url = Deno.env.get("SUPABASE_URL")!;
  const body = await req.json().catch(() => ({}));
  const conversationId = String(body?.conversation_id || "");
  if (!conversationId) return json({ error: "conversation_id é obrigatório." }, 400);
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: conv } = await asUser.from("whatsapp_conversations").select("id,inbox_id,contact_phone,contact_name").eq("id", conversationId).maybeSingle();
  if (!conv) return json({ error: "Conversa não encontrada ou sem permissão." }, 404);
  const sb = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: inbox } = await sb.from("whatsapp_inboxes").select("*").eq("id", conv.inbox_id).maybeSingle();
  if (!inbox || inbox.provider !== "meta_cloud_api") return json({ error: "Esta conversa não é da API oficial." }, 400);
  const { windowOpen } = await import("../_shared/channel-bridge.ts");
  if (await windowOpen(sb, conv.id)) return json({ error: "A janela de 24 h da API oficial ainda está aberta: continue por aqui. A troca para o número direto só vale depois que o prazo expirar." }, 400);
  const tgt = await bridgeFor(sb, inbox, conv.contact_phone, conv.contact_name, undefined, conv.id);
  if (!tgt) return json({ error: "Ponte indisponível: ative-a em Atendimento > Resumo diário e confira se a caixa direta está conectada." }, 400);
  return json({ ok: true, direct_conversation_id: tgt.conversationId, direct_inbox_id: tgt.inbox.id });
}));
