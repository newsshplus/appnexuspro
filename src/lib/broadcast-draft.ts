import { supabase } from "@/integrations/supabase/client";
import { cleanPhone } from "@/lib/customer-segments";

export interface Recipient { phone: string; name: string | null }
const db = supabase as any;

/** Tira da lista quem pediu para sair e quem já recebeu campanha nos últimos N dias (proteção contra bloqueio e incômodo). */
export async function filterRecipients(list: Recipient[], restDays = 15): Promise<{ recipients: Recipient[]; removed: number }> {
  const blocked = new Set<string>();
  const since = new Date(Date.now() - restDays * 86400000).toISOString();
  const collect = async (build: (a: number, b: number) => any) => {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await build(from, from + 999);
      if (error) throw error;
      (data || []).forEach((r: any) => blocked.add(cleanPhone(r.phone)));
      if ((data || []).length < 1000) return;
    }
  };
  await collect((a, b) => db.from("whatsapp_optouts").select("phone").order("phone").range(a, b));
  await collect((a, b) => db.from("whatsapp_broadcast_recipients").select("id, phone").eq("status", "sent").gte("sent_at", since).order("id").range(a, b));
  const uniq = [...new Map(list.map((r) => [cleanPhone(r.phone), r])).entries()].filter(([p]) => p);
  const recipients = uniq.filter(([p]) => !blocked.has(p)).map(([p, r]) => ({ phone: p, name: r.name }));
  return { recipients, removed: list.length - recipients.length };
}

/** Cria a campanha SEMPRE como rascunho; o envio só começa quando alguém clica em Iniciar no Disparo em massa. */
export async function createBroadcastDraft(p: { inboxId: string; name: string; message: string; recipients: Recipient[] }): Promise<void> {
  const { data: u } = await supabase.auth.getUser();
  const { data: b, error } = await db.from("whatsapp_broadcasts").insert({ inbox_id: p.inboxId, name: p.name.trim(), message: p.message.trim(), created_by: u.user?.id ?? null }).select("id").single();
  if (error || !b) throw new Error(error?.message ?? "Erro ao criar campanha");
  const { error: e2 } = await db.from("whatsapp_broadcast_recipients").insert(p.recipients.map((r) => ({ broadcast_id: b.id, ...r })));
  if (e2) { await db.from("whatsapp_broadcasts").delete().eq("id", b.id); throw new Error(e2.message); }
}
