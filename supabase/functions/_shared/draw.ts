import { awayNow } from "./rotation.ts";
// Sorteio de vendedor: último recurso, quando ninguém atende o cliente e a IA ou o sistema não resolveram sozinhos.
export const drawSeller = (ids: string[]): string | null => (ids.length ? ids[Math.floor(Math.random() * ids.length)] : null);
/** Sorteio que não muda: o mesmo cliente cai sempre na mesma pessoa, sem precisar gravar nada. */
export function drawFor(key: string, ids: string[]): string {
  let best = "", top = -1;
  // Cada pessoa tira um número para este cliente; entrar ou sair alguém da equipe não embaralha os demais.
  for (const id of ids) { let h = 2166136261; for (const c of `${key}|${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); h = (h ^ (h >>> 13)) >>> 0; if (h > top) { top = h; best = id; } }
  return best;
}
/** Quem pode ser sorteado: usuário com perfil de vendedor e nome ligado. Administrador e quem está ausente ficam fora. */
export async function sellerPool(sb: any, now = Date.now()): Promise<string[]> {
  const [{ data: roles }, { data: links }, away] = await Promise.all([sb.from("user_roles").select("user_id").eq("role", "user"), sb.from("seller_assignments").select("user_id,seller_name"), awayNow(sb, now)]);
  const linked = new Set((links || []).filter((l: any) => String(l.seller_name || "").trim()).map((l: any) => String(l.user_id)));
  return ([...new Set((roles || []).map((r: any) => String(r.user_id)))] as string[]).filter((id) => linked.has(id) && !away.has(id)).sort();
}

export interface Reach { /** Perfil de vendedor e nome ligado: entra no sorteio de carrinhos. */ carts: boolean; /** Caixas de WhatsApp em que também pode enviar. */ inboxes: string[] }
export interface DrawReach { people: Record<string, Reach>; /** Todas as caixas. */ inboxes: string[]; /** Caixas em que o sorteio não encontra ninguém. */ empty: string[] }
/** Quem o sorteio alcança, sem contar férias. As mesmas regras do sorteio, para o administrador ver o que falta em cada pessoa. */
export async function drawReach(sb: any, ids: string[]): Promise<DrawReach> {
  const [roles, links, boxes, perms] = await Promise.all([sb.from("user_roles").select("user_id").eq("role", "user"), sb.from("seller_assignments").select("user_id,seller_name"), sb.from("whatsapp_inboxes").select("id,name"), sb.from("whatsapp_inbox_permissions").select("user_id,inbox_id,can_send")]);
  for (const r of [roles, links, boxes, perms]) if (r.error) throw r.error;
  const seller = new Set((roles.data || []).map((r: any) => String(r.user_id))), linked = new Set((links.data || []).filter((l: any) => String(l.seller_name || "").trim()).map((l: any) => String(l.user_id)));
  const pool = [...seller].filter((id) => linked.has(id)) as string[], names = new Map<string, string>((boxes.data || []).map((b: any) => [String(b.id), String(b.name || "Sem nome")]));
  const of = (id: string) => [...names].filter(([box]) => (perms.data || []).some((p: any) => String(p.user_id) === id && String(p.inbox_id) === box && p.can_send !== false)).map(([, n]) => n);
  const reach = new Map(pool.map((id) => [id, of(id)]));
  return { people: Object.fromEntries(ids.map((id) => [id, { carts: reach.has(id), inboxes: reach.get(id) || [] }])), inboxes: [...names.values()], empty: [...names].filter(([box]) => !pool.some((id) => (perms.data || []).some((p: any) => String(p.user_id) === id && String(p.inbox_id) === box && p.can_send !== false))).map(([, n]) => n) };
}
