import { supabase } from "@/integrations/supabase/client";

export interface SendableInbox { id: string; name: string; instance_name: string }

/** Caixas conectadas que o usuário pode usar para enviar (admin: todas; demais: as com permissão de envio). */
export async function loadSendableInboxes(userId: string | undefined, isAdmin: boolean): Promise<SendableInbox[]> {
  const { data } = await (supabase as any).from("whatsapp_inboxes").select("id, name, instance_name").eq("status", "connected").order("name");
  let list: SendableInbox[] = data || [];
  if (!isAdmin && userId) {
    const { data: perms } = await (supabase as any).from("whatsapp_inbox_permissions").select("inbox_id, can_send").eq("user_id", userId);
    const allowed = new Set((perms || []).filter((p: any) => p.can_send !== false).map((p: any) => p.inbox_id));
    list = list.filter((i) => allowed.has(i.id));
  }
  return list;
}
