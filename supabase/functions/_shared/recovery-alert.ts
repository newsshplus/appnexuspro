// Aviso diário no sino do sistema: quantos clientes de cada vendedor valem contato hoje. Não envia nada a cliente.
import { CONTACT_ACTION, buildRecovery, leadCode, readContact, resting, type Contact, type Lead } from "./recovery.ts";
import { loadDeals, loadSales } from "./recovery-data.ts";

export const DAILY = 5;
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
export interface Seller { user_id: string; seller_name: string }
/** Dono do cliente: quem já vende para ele; sem histórico, quem recebeu o carrinho ou fez o orçamento. */
export function ownerOf(l: Lead, sellers: Seller[]): string {
  return sellers.find((s) => norm(s.seller_name) && norm(s.seller_name) === norm(l.seller))?.user_id || (l.sellerId && sellers.some((s) => s.user_id === l.sellerId) ? l.sellerId : "");
}
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
/** Sem nome de cliente no texto: os dados ficam só na tela, com o acesso de cada um. */
export function alertsFor(leads: Lead[], contacts: Contact[], sellers: Seller[], now = new Date(), managers: string[] = []): { user_id: string; title: string; message: string }[] {
  const rest = resting(contacts, now), mine = new Map<string, Lead[]>(), loose: Lead[] = [];
  for (const l of leads) { if (rest.has(leadCode(l.key))) continue; const o = ownerOf(l, sellers), had = mine.get(o); if (!o) loose.push(l); else if (had) had.push(l); else mine.set(o, [l]); }
  // Cliente sem vendedor ligado a um usuário não pode ficar sem dono: o gestor é avisado.
  const boss = loose.length ? managers.map((user_id) => ({ user_id, title: TITLE, message: `${loose.length === 1 ? "1 cliente para recuperar está" : `${loose.length} clientes para recuperar estão`} sem vendedor vinculado a um usuário do sistema. Vincule os vendedores no Admin ou distribua pela tela Vendas > Inteligência de Vendas > Recuperação e vendas futuras.` })) : [];
  return [...boss, ...[...mine].map(([user_id, list]) => {
    const top = list.slice(0, DAILY), n = top.length, expected = top.reduce((a, l) => a + l.expected, 0);
    return { user_id, title: TITLE, message: `${n === 1 ? "1 cliente seu vale" : `${n} clientes seus valem`} contato hoje, por e-mail ou ligação.${expected >= 1 ? ` Pelo histórico da loja, ${n === 1 ? "ele representa" : "juntos representam"} cerca de ${brl(expected)} em vendas nos próximos 30 dias.` : ""} Veja a lista em Vendas > Meu dia.` };
  })];
}
export const TITLE = "Clientes para recuperar hoje";

export async function sendRecoveryAlerts(sb: any, now = new Date()): Promise<{ sent: number; skipped?: string }> {
  const start = new Date(now.getTime() - 3 * 3600_000).toISOString().slice(0, 10) + "T03:00:00Z";
  const { data: had, error: e0 } = await sb.from("notifications").select("id").eq("title", TITLE).gte("created_at", start).limit(1);
  if (e0) throw e0;
  if (had?.length) return { sent: 0, skipped: "aviso de hoje já enviado" };
  const [{ data: sellers, error: e1 }, { data: admins }] = await Promise.all([sb.from("seller_assignments").select("user_id,seller_name"), sb.from("user_roles").select("user_id").eq("role", "admin").limit(20)]);
  if (e1) throw e1;
  const managers = [...new Set((admins || []).map((a: any) => String(a.user_id)))] as string[];
  if (!managers.length) return { sent: 0, skipped: "nenhum administrador cadastrado" };
  const [rows, { deals }, { data: log }] = await Promise.all([
    loadSales(sb), loadDeals(sb),
    sb.from("activity_logs").select("user_id,details,created_at").eq("action", CONTACT_ACTION).gte("created_at", new Date(now.getTime() - 100 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(1000),
  ]);
  const contacts = (log || []).map(readContact).filter(Boolean) as Contact[];
  let sent = 0;
  for (const a of alertsFor(buildRecovery(rows, deals, now, { test: false }).leads, contacts, sellers || [], now, managers)) {
    const { data: n, error } = await sb.from("notifications").insert({ sender_id: managers[0], title: a.title, message: a.message, target_type: "specific" }).select("id").single();
    if (error) throw error;
    const { error: e2 } = await sb.from("notification_targets").insert({ notification_id: n.id, user_id: a.user_id });
    if (e2) { await sb.from("notifications").delete().eq("id", n.id); throw e2; }
    sent++;
  }
  return { sent };
}
