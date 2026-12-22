import { supabase } from "@/integrations/supabase/client";
import { phoneTail } from "@/lib/customer360";
import type { Lead } from "../../../supabase/functions/_shared/recovery";

const db = supabase as any;
const must = (r: any) => { if (r.error) throw r.error; return r.data; };

/** Passa o cliente a um vendedor: contato no CRM em nome dele, tarefa para hoje no "Meu dia" e aviso no sino. Nada vai ao cliente. */
export async function passLead(l: Lead, to: { user_id: string }, me: string, title: string, description: string, quiet = false): Promise<{ notified: boolean }> {
  const tail = phoneTail(l.phone);
  let found: { id: string }[] = l.email ? must(await db.from("crm_contacts").select("id").eq("email_normalized", l.email).limit(1)) : [];
  if (!found.length && tail.length === 8) found = must(await db.from("crm_contacts").select("id").like("phone_normalized", `%${l.phone.slice(0, 2)}%${tail}`).limit(1));
  let id = found[0]?.id;
  if (id) must(await db.rpc("crm_transfer_contact", { _contact_id: id, _new_owner: to.user_id, _reason: "Repasse para recuperação de venda" }));
  else id = must(await db.from("crm_contacts").insert({ full_name: l.name || "Cliente", phone: l.phone || null, email: l.email || null, source: "import", assigned_to: to.user_id, created_by: me }).select("id").single()).id;
  const due = new Date(); due.setHours(18, 0, 0, 0);
  must(await db.from("crm_tasks").insert({ contact_id: id, title, description, priority: "high", due_at: due.toISOString(), owner_user_id: to.user_id, created_by: me }));
  return quiet ? { notified: true } : { notified: await notifySeller(to.user_id, me, 1) };
}

/** A tarefa já está criada: falha no sino não desfaz o repasse, só é informada. */
export async function notifySeller(userId: string, me: string, count: number): Promise<boolean> {
  const n = await db.from("notifications").insert({ sender_id: me, title: count === 1 ? "Novo cliente para recuperar" : "Novos clientes para recuperar", message: `O gestor passou ${count === 1 ? "um cliente" : `${count} clientes`} para você. Veja em Vendas > Meu dia, nas tarefas de hoje.`, target_type: "specific" }).select("id").single();
  if (n.error) return false;
  const t = await db.from("notification_targets").insert({ notification_id: n.data.id, user_id: userId });
  return !t.error;
}
