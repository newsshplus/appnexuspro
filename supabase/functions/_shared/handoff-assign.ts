// Coloca a conversa na fila de uma pessoa: escolhe o setor, o atendente com menos conversas, um vendedor sorteado ou o bolsão.
import { drawSeller, sellerPool } from "./draw.ts";
import { awayNow } from "./rotation.ts";
import { loadSectors, matchSector } from "./whatsapp-handoff-routing.ts";

export async function assignHandoff(sb: any, inboxId: string, conversationId: string, reason: string, context: string, sectorName = ""): Promise<void> {
  const now = new Date().toISOString();
  // Setor: 1) o indicado; 2) palavras-chave do que o cliente escreveu; 3) setor padrão.
  let teamId: string | null = sectorName ? matchSector(await loadSectors(sb, inboxId), sectorName)?.id || null : null;
  if (!teamId) {
    const { data: routed, error: routeError } = await sb.rpc("route_whatsapp_conversation_team", { _inbox_id: inboxId, _message: context });
    if (routeError) throw new Error("Não foi possível determinar a fila de atendimento: " + routeError.message);
    teamId = routed || null;
  }
  // Primeiro atendente do setor (menos conversas abertas); sem ninguém no setor, sorteio.
  let autoAssignee: string | null = null;
  if (teamId) {
    try {
      const away = [...(await awayNow(sb)).keys()];
      const first = await sb.rpc("pick_whatsapp_team_member", { _team_id: teamId, ...(away.length ? { _exclude: away } : {}) });
      let picked = first.data;
      // Banco com a função antiga, sem a lista de ausentes.
      if (first.error && away.length) { ({ data: picked } = await sb.rpc("pick_whatsapp_team_member", { _team_id: teamId })); if (away.includes(String(picked))) picked = null; }
      if (picked) autoAssignee = String(picked);
    } catch (_) { /* cai no bolsão */ }
  }
  // A IA já não resolveu e o setor não tem quem atenda: sorteia entre os vendedores com acesso a esta caixa. Sem ninguém, bolsão.
  if (!autoAssignee) {
    try {
      const { data: perms } = await sb.from("whatsapp_inbox_permissions").select("user_id,can_send").eq("inbox_id", inboxId), can = new Set((perms || []).filter((p: any) => p.can_send !== false).map((p: any) => String(p.user_id)));
      autoAssignee = drawSeller((await sellerPool(sb)).filter((id) => can.has(id)));
    } catch (_) { /* cai no bolsão */ }
  }
  const base = {
    assigned_team_id: teamId,
    ...(autoAssignee ? { assigned_to: autoAssignee } : {}),
    bot_paused_until: null,
    handoff_status: autoAssignee ? "accepted" : "pending",
    handoff_reason: reason.slice(0, 500),
    handoff_requested_at: now,
    handoff_resolved_at: null,
    handoff_resolved_by: null,
  };
  let { error } = await sb.from("whatsapp_conversations").update({
    ...base, assigned_at: now, in_pool: !autoAssignee, escalation_tried: [],
  }).eq("id", conversationId).eq("inbox_id", inboxId);
  if (error && /assigned_at|in_pool|escalation_tried/.test(error.message || "")) {
    ({ error } = await sb.from("whatsapp_conversations").update(base).eq("id", conversationId).eq("inbox_id", inboxId));
  }
  if (error) throw new Error("Não foi possível registar a transferência: " + error.message);
}
