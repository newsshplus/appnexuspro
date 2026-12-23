// O dia de quem está ausente, para quem cobre: retornos marcados, chamadas perdidas e orçamentos. Só durante a ausência.
import { awayUntil, brDay, coveredBy, readRotation, type Rotation } from "./rotation.ts";

const DAY = 86_400_000, tail = (p: unknown) => String(p ?? "").replace(/\D/g, "").slice(-8);
export interface CoverTask { id: string; title: string; description: string | null; due_at: string; name: string; phone: string; email: string }
export interface CoverCall { id: string; phone: string; at: string; times: number }
export interface CoverQuote { id: string; name: string; phone: string; value: number; at: string }
export interface CoverDay { id: string; name: string; until: string; tasks: CoverTask[]; calls: CoverCall[]; quotes: CoverQuote[] }
/** Fim do dia de hoje em Brasília. */
export const endOfDay = (now = Date.now()): string => new Date(Date.parse(`${brDay(now)}T03:00:00Z`) + DAY).toISOString();
const must = (r: any) => { if (r.error) throw r.error; return r.data || []; };

/** Retornos marcados até hoje e ainda não feitos, por pessoa. Com `late`, só os de dias anteriores. */
export async function dueTasks(sb: any, ids: string[], now = Date.now(), late = false): Promise<Map<string, number>> {
  const m = new Map<string, number>(); if (!ids.length) return m;
  try { for (const t of must(await sb.from("crm_tasks").select("id,owner_user_id").in("owner_user_id", ids).in("status", ["pending", "in_progress"]).lt("due_at", late ? `${brDay(now)}T03:00:00Z` : endOfDay(now)).limit(1000))) m.set(t.owner_user_id, (m.get(t.owner_user_id) || 0) + 1); }
  catch (e) { console.error("Retornos marcados:", (e as any)?.message || e); }
  return m;
}
/** Retornos concluídos por colegas durante a ausência que acabou. */
export async function doneTasks(sb: any, rot: Rotation, ids: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const id of ids) try { const a = rot.away[id], l = must(await sb.from("crm_tasks").select("id").eq("owner_user_id", id).eq("status", "done").gte("completed_at", `${a.from}T03:00:00Z`).lt("completed_at", endOfDay(Date.parse(`${a.to}T12:00:00Z`))).limit(500)); if (l.length) m.set(id, l.length); } catch (e) { console.error("Retornos concluídos:", (e as any)?.message || e); }
  return m;
}
export async function coverDay(sb: any, user: string, now = Date.now()): Promise<CoverDay[]> {
  const rot = await readRotation(sb), ids = coveredBy(rot, user, now); if (!ids.length) return [];
  const since = new Date(now - 3 * DAY).toISOString();
  const [names, tasks, missed, calls, quotes] = await Promise.all([
    sb.from("seller_assignments").select("user_id,seller_name").in("user_id", ids).then(must),
    sb.from("crm_tasks").select("id,title,description,due_at,owner_user_id,crm_contacts(full_name,phone,email)").in("owner_user_id", ids).in("status", ["pending", "in_progress"]).lt("due_at", endOfDay(now)).order("due_at").limit(100).then(must),
    sb.from("nexuspro_telephony_call_sessions").select("id,remote_party,started_at,assigned_user_id").in("assigned_user_id", ids).eq("direction", "inbound").eq("status", "missed").gte("started_at", since).order("started_at", { ascending: false }).limit(100).then(must),
    sb.from("nexuspro_telephony_call_sessions").select("id,remote_party,started_at,status").gte("started_at", since).neq("status", "missed").order("started_at", { ascending: false }).limit(1000).then(must),
    sb.from("pdv_orders").select("id,customer_name,customer_phone,total_value,created_at,seller_id").in("seller_id", ids).in("status", ["sent", "awaiting_payment"]).lt("created_at", new Date(now - 2 * DAY).toISOString()).gte("created_at", new Date(now - 30 * DAY).toISOString()).order("total_value", { ascending: false }).limit(60).then(must),
  ]);
  return ids.flatMap((id) => {
    const by = new Map<string, CoverCall>();
    // Chamada já retornada por qualquer pessoa sai da lista; o mesmo número conta uma vez.
    for (const c of missed.filter((c: any) => c.assigned_user_id === id && tail(c.remote_party).length === 8)) { const k = tail(c.remote_party), had = by.get(k); if (had) { had.times++; continue; } if (!calls.some((x: any) => x.status !== "failed" && tail(x.remote_party) === k && x.started_at > c.started_at)) by.set(k, { id: c.id, phone: c.remote_party, at: c.started_at, times: 1 }); }
    const d: CoverDay = {
      id, until: awayUntil(rot, id, now)!, name: String(names.find((n: any) => n.user_id === id)?.seller_name || "colega").trim(), calls: [...by.values()],
      tasks: tasks.filter((t: any) => t.owner_user_id === id).map((t: any) => ({ id: t.id, title: t.title, description: t.description, due_at: t.due_at, name: t.crm_contacts?.full_name || "", phone: t.crm_contacts?.phone || "", email: t.crm_contacts?.email || "" })),
      quotes: quotes.filter((q: any) => q.seller_id === id).slice(0, 20).map((q: any) => ({ id: String(q.id), name: q.customer_name || "Cliente", phone: q.customer_phone || "", value: Number(q.total_value) || 0, at: q.created_at })),
    };
    return d.tasks.length || d.calls.length || d.quotes.length ? [d] : [];
  });
}
/** Conclui um retorno de quem está ausente e deixa registrado na ficha quem atendeu. Falso quando a tarefa não é de alguém que a pessoa cobre hoje. */
export async function coverDone(sb: any, user: string, task: string, now = Date.now()): Promise<boolean> {
  const ids = coveredBy(await readRotation(sb), user, now); if (!ids.length || !task) return false;
  const [t] = must(await sb.from("crm_tasks").update({ status: "done", completed_at: new Date(now).toISOString() }).eq("id", task).in("owner_user_id", ids).in("status", ["pending", "in_progress"]).select("id,contact_id,title")); if (!t) return false;
  const [me] = must(await sb.from("seller_assignments").select("seller_name").eq("user_id", user).limit(1));
  const { error } = await sb.from("crm_timeline_events").insert({ contact_id: t.contact_id, event_type: "note.created", summary: `${t.title}: feito por ${String(me?.seller_name || "").trim() || "um colega"} durante a ausência do vendedor.`, details: {}, channel: "crm", actor_user_id: user });
  if (error) console.error("Registro da cobertura na ficha:", error.message); return true;
}
