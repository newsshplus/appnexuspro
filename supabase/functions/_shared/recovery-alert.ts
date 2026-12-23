// Aviso diário no sino do sistema: quantos clientes de cada vendedor valem contato hoje. Não envia nada a cliente.
import { loadCartOwners } from "./cart-owner.ts";
import { runAuto } from "./cart-pass.ts";
import { awayNow, awayUntil, backToday, bell, brDate, brDay, coverOf, readRotation, type Rotation } from "./rotation.ts";
import { doneTasks, dueTasks } from "./cover-day.ts";
import { drawFor, sellerPool } from "./draw.ts";
import { weekMoney } from "./recovery-week.ts";
import { PLAN_KEY, parsePlan, planAlerts } from "./sales-plan.ts";
import { BACKUP_KEY, backupAlerts } from "./backup-watch.ts";
import { loadOpenTitles, receivableAlerts } from "./receivable-watch.ts";
import { loadOpenCases, warrantyAlerts } from "./warranty-watch.ts";
import { readTouch, type Touch } from "./touches.ts";
import { CONTACT_ACTION, buildRecovery, dayOf, leadCode, outcomes, reached, readContact, resting, type Contact, type Lead, type Purchase } from "./recovery.ts";
import { loadDeals, loadSales } from "./recovery-data.ts";

export const DAILY = 5;
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
export interface Seller { user_id: string; seller_name: string }
/** Dono do cliente: quem já vende para ele; sem histórico, quem recebeu o carrinho ou fez o orçamento; sem ninguém, sorteio entre `pool`. */
export function ownerOf(l: Lead, sellers: Seller[], pool: string[] = []): string {
  return sellers.find((s) => norm(s.seller_name) && norm(s.seller_name) === norm(l.seller))?.user_id || (l.sellerId && sellers.some((s) => s.user_id === l.sellerId) ? l.sellerId : "") || (norm(l.seller) ? "" : drawFor(l.key, pool));
}
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
/** Sem nome de cliente no texto: os dados ficam só na tela, com o acesso de cada um. */
export function alertsFor(leads: Lead[], contacts: Contact[], sellers: Seller[], now = new Date(), managers: string[] = [], pool: string[] = []): { user_id: string; title: string; message: string }[] {
  const rest = resting(contacts, now), mine = new Map<string, Lead[]>(), loose: Lead[] = [];
  for (const l of leads) { if (rest.has(leadCode(l.key))) continue; const o = ownerOf(l, sellers, pool), had = mine.get(o); if (!o) loose.push(l); else if (had) had.push(l); else mine.set(o, [l]); }
  // Cliente sem vendedor ligado a um usuário não pode ficar sem dono: o gestor é avisado.
  const boss = loose.length ? managers.map((user_id) => ({ user_id, title: TITLE, message: `${loose.length === 1 ? "1 cliente para recuperar está" : `${loose.length} clientes para recuperar estão`} sem vendedor vinculado a um usuário do sistema. Vincule os vendedores no Admin ou distribua pela tela Vendas > Inteligência de Vendas > Recuperação e vendas futuras.` })) : [];
  return [...boss, ...[...mine].map(([user_id, list]) => {
    const top = list.slice(0, DAILY), n = top.length, vip = list.filter((l) => l.vip).length, expected = top.reduce((a, l) => a + l.expected, 0), carts = list.filter((l) => l.source === "carrinho"), inCarts = carts.reduce((a, l) => a + l.value, 0);
    return { user_id, title: TITLE, message: `${n === 1 ? "1 cliente seu vale" : `${n} clientes seus valem`} contato hoje, por e-mail ou ligação.${expected >= 1 ? ` Pelo histórico da loja, ${n === 1 ? "ele representa" : "juntos representam"} cerca de ${brl(expected)} em vendas nos próximos 30 dias.` : ""}${carts.length ? ` Carrinhos do site sem contato: ${carts.length}, somando ${brl(inCarts)}. Quanto antes falar, melhor.` : ""}${vip ? ` Atenção: ${vip === 1 ? "1 dos seus clientes que mais compram está" : `${vip} dos seus clientes que mais compram estão`} sem comprar no prazo normal ou com compra parada.` : ""} Veja a lista em Vendas > Meu dia.` };
  })];
}
export const TITLE = "Clientes para recuperar hoje";

export interface Care { user_id: string; name: string; open: number; expected: number; week: number; last: number | null }
/** Quem está cuidando da carteira: clientes esperando contato, valor esperado e contatos (e-mail ou ligação) nos últimos 7 dias. */
export function careOf(leads: Lead[], contacts: Contact[], sellers: Seller[], now = new Date(), pool: string[] = []): Care[] {
  const rest = resting(contacts, now), today = dayOf(now.toISOString()), out = new Map<string, Care>();
  for (const s of sellers) if (!out.has(s.user_id)) out.set(s.user_id, { user_id: s.user_id, name: s.seller_name, open: 0, expected: 0, week: 0, last: null });
  for (const l of leads) { const c = rest.has(leadCode(l.key)) ? undefined : out.get(ownerOf(l, sellers, pool)); if (c) { c.open++; c.expected += l.expected; } }
  for (const x of contacts) { const c = out.get(x.userId || ""); if (!c || !reached(x.how)) continue; if (today - x.day < 7) c.week++; c.last = c.last === null ? today - x.day : Math.min(c.last, today - x.day); }
  return [...out.values()].filter((c) => c.open || c.last !== null).sort((a, b) => b.expected - a.expected);
}
export const WEEK_TITLE = "Recuperação de vendas: balanço da semana";
/** Segunda-feira, só para o gestor. Compras contadas até 30 dias depois do contato, nos últimos 30 dias. */
export function weekSummary(leads: Lead[], contacts: Contact[], sellers: Seller[], rows: Purchase[], now = new Date(), money = "", pool: string[] = []): string {
  const care = careOf(leads, contacts, sellers, now, pool), today = dayOf(now.toISOString()), o = outcomes(contacts.filter((c) => today - c.day <= 30), rows, now);
  const week = care.reduce((a, c) => a + c.week, 0), idle = care.filter((c) => c.open && !c.week);
  return `${week === 0 ? "Nenhum cliente foi contatado" : `${week} contato${week === 1 ? " feito" : "s feitos"}`} nos últimos 7 dias.${o.contacted ? ` ${o.contacted === 1 ? "Do único cliente contatado" : `Dos ${o.contacted} clientes contatados`} em 30 dias, ${o.bought} ${o.bought === 1 ? "comprou" : "compraram"} depois, somando ${brl(o.revenue)}.` : ""}${idle.length ? ` Sem nenhum contato na semana: ${idle.map((c) => `${c.name} (${c.open} esperando)`).join(", ")}.` : ""}${money} Detalhes em Vendas > Inteligência de Vendas > Recuperação e vendas futuras.`;
}

type Alert = { user_id: string; title: string; message: string };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Conversas do WhatsApp com mensagem que a pessoa ausente ainda não abriu. */
async function unreadOf(sb: any, ids: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  try { const { data, error } = await sb.from("whatsapp_conversations").select("id,assigned_to").in("assigned_to", ids).eq("status", "open").gt("unread_count", 0).limit(1000); if (error) throw error; for (const c of data || []) m.set(c.assigned_to, (m.get(c.assigned_to) || 0) + 1); }
  catch (e) { console.error("Conversas de ausentes:", (e as any)?.message || e); }
  return m;
}
/** Avisos sobre ausentes: quem cobre recebe o que espera; o gestor vê tudo, inclusive quem está sem cobertura. */
export function awayAlerts(care: Care[], sellers: Seller[], rot: Rotation, unread: Map<string, number>, managers: string[], now = Date.now(), due = new Map<string, number>()): Alert[] {
  const name = (id: string) => sellers.find((s) => s.user_id === id)?.seller_name.trim() || "", covers = new Map<string, string[]>(), all: string[] = [];
  for (const id of Object.keys(rot.away)) {
    const until = awayUntil(rot, id, now), who = name(id), open = care.find((c) => c.user_id === id)?.open || 0, chats = unread.get(id) || 0, tasks = due.get(id) || 0; if (!until || !who || (!open && !chats && !tasks)) continue;
    const parts = [tasks ? plural(tasks, "retorno marcado até hoje", "retornos marcados até hoje") : "", open ? `${plural(open, "cliente", "clientes")} esperando contato` : "", chats ? `${plural(chats, "conversa do WhatsApp com mensagem não lida", "conversas do WhatsApp com mensagem não lida")}` : ""].filter(Boolean), what = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}` : parts[0], c = coverOf(rot, id, now);
    all.push(`${who} está ausente até ${brDate(until)} e tem ${what}. ${c && name(c) ? `${name(c)} está cobrindo.` : "Ninguém está cobrindo."}`);
    if (c && name(c)) (covers.get(c) ?? covers.set(c, []).get(c)!).push(`${who}, até ${brDate(until)}: ${what}.`);
  }
  return [...[...covers].map(([user_id, l]) => ({ user_id, title: "Clientes que você está cobrindo", message: `${l.join(" ")} Os clientes aparecem marcados em Vendas > Meu dia.` })), ...(all.length ? managers.map((user_id) => ({ user_id, title: "Clientes de quem está ausente", message: `${all.join(" ")} Veja em Vendas > Inteligência de Vendas > Recuperação e vendas futuras.` })) : [])];
}
/** Na véspera (no sábado, vale até segunda): quem vai sair sem ninguém para cobrir. */
export function leavingAlert(care: Care[], sellers: Seller[], rot: Rotation, managers: string[], now = Date.now()): Alert[] {
  const day = brDay(now), last = brDay(now + (new Date(now - 3 * 3600_000).getUTCDay() === 6 ? 2 : 1) * 86_400_000);
  const l = Object.entries(rot.away).filter(([, a]) => a.from > day && a.from <= last && (!a.cover || awayUntil(rot, a.cover, Date.parse(`${a.from}T12:00:00Z`)))).flatMap(([id, a]) => { const who = sellers.find((s) => s.user_id === id)?.seller_name.trim(), open = care.find((c) => c.user_id === id)?.open || 0; return who ? [`${who} sai em ${brDate(a.from)}, volta depois de ${brDate(a.to)} e tem ${plural(open, "cliente", "clientes")} esperando contato.`] : []; });
  return l.length ? managers.map((user_id) => ({ user_id, title: "Ausência sem cobertura", message: `${l.join(" ")} Escolha quem cobre em Vendas > Inteligência de Vendas > Carrinhos prioritários > Férias e sorteio.` })) : [];
}

/** Primeira manhã de quem voltou (na segunda, vale quem voltou no fim de semana): o que foi feito e o que espera. */
export function backAlerts(care: Care[], contacts: Contact[], sellers: Seller[], rot: Rotation, unread: Map<string, number>, due: Map<string, number>, done: Map<string, number>, now = Date.now()): Alert[] {
  return backToday(rot, now).flatMap((id) => {
    const who = sellers.find((s) => s.user_id === id)?.seller_name.trim(); if (!who) return [];
    const { from, to } = rot.away[id], a = dayOf(from), b = dayOf(to), n = new Set(contacts.filter((c) => c.cover === who && reached(c.how) && c.day >= a && c.day <= b).map((c) => c.code)).size, did = done.get(id) || 0;
    const open = care.find((c) => c.user_id === id)?.open || 0, chats = unread.get(id) || 0, tasks = due.get(id) || 0;
    const made = [n ? `${plural(n, "cliente seu recebeu", "clientes seus receberam")} contato` : "", did ? `${plural(did, "retorno foi concluído", "retornos foram concluídos")}` : ""].filter(Boolean).join(" e "), wait = [tasks ? plural(tasks, "retorno marcado até hoje", "retornos marcados até hoje") : "", chats ? plural(chats, "conversa do WhatsApp com mensagem não lida", "conversas do WhatsApp com mensagem não lida") : "", open ? `${plural(open, "cliente", "clientes")} para recuperar` : ""].filter(Boolean).join(", ");
    return made || wait ? [{ user_id: id, title: "O que aconteceu na sua ausência", message: `De ${brDate(from)} a ${brDate(to)}: ${made ? `${made}.` : "nenhum contato registrado com os seus clientes."}${wait ? ` Esperando você agora: ${wait}.` : ""} Comece por Vendas > Meu dia.` }] : [];
  });
}

export async function sendRecoveryAlerts(sb: any, now = new Date()): Promise<{ sent: number; skipped?: string }> {
  const start = new Date(now.getTime() - 3 * 3600_000).toISOString().slice(0, 10) + "T03:00:00Z";
  const { data: had, error: e0 } = await sb.from("notifications").select("id").eq("title", TITLE).gte("created_at", start).limit(1);
  if (e0) throw e0;
  if (had?.length) return { sent: 0, skipped: "aviso de hoje já enviado" };
  const [{ data: sellers, error: e1 }, { data: admins }] = await Promise.all([sb.from("seller_assignments").select("user_id,seller_name"), sb.from("user_roles").select("user_id").eq("role", "admin").limit(20)]);
  if (e1) throw e1;
  const managers = [...new Set((admins || []).map((a: any) => String(a.user_id)))] as string[];
  if (!managers.length) return { sent: 0, skipped: "nenhum administrador cadastrado" };
  // Antes de cobrar o vendedor, o sistema registra as conversas e ligações que ele já fez.
  const rows = await loadSales(sb);
  await runAuto(sb, () => loadCartOwners(sb, now.getTime()), now.getTime(), rows);
  const [pool, away] = await Promise.all([sellerPool(sb, now.getTime()), awayNow(sb, now.getTime())]);
  const [{ deals }, { data: log }] = await Promise.all([
    loadDeals(sb),
    sb.from("activity_logs").select("user_id,details,created_at").eq("action", CONTACT_ACTION).gte("created_at", new Date(now.getTime() - 100 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(1000),
  ]);
  const contacts = (log || []).map(readContact).filter(Boolean) as Contact[];
  const { leads } = buildRecovery(rows, deals, now, { test: false }), monday = new Date(now.getTime() - 3 * 3600_000).getUTCDay() === 1;
  let money = "";
  if (monday) try { money = await weekMoney(sb, (log || []).map(readTouch).filter((t: Touch | null): t is Touch => !!t), rows, now.getTime()); } catch (e) { console.error("Balanço em dinheiro:", (e as any)?.message || e); }
  const rot = await readRotation(sb).catch(() => null);
  const home = rot ? backToday(rot, now.getTime()) : [];
  const back = rot && home.length ? backAlerts(careOf(leads, contacts, sellers || [], now, pool), contacts, sellers || [], rot, await unreadOf(sb, home), await dueTasks(sb, home, now.getTime()), await doneTasks(sb, rot, home), now.getTime()) : [];
  // Promessa com data que passou: some do dia a dia sem ninguém notar.
  if (monday && sellers?.length) { const late = await dueTasks(sb, sellers.map((s: Seller) => s.user_id), now.getTime(), true); if (late.size) money += ` Retornos marcados e atrasados: ${[...late].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${sellers.find((s: Seller) => s.user_id === id)?.seller_name.trim() || "sem nome"} (${n})`).join(", ")}.`; }
  const week = monday && sellers?.length ? managers.map((user_id) => ({ user_id, title: WEEK_TITLE, message: weekSummary(leads, contacts, sellers, rows, now, money, pool) })) : [];
  // Quem está de férias não é cobrado: quem cobre e o gestor ficam sabendo quem espera.
  const unread = away.size ? await unreadOf(sb, [...away.keys()]) : new Map<string, number>();
  const absent = rot && away.size ? awayAlerts(careOf(leads, contacts, sellers || [], now, pool), sellers || [], rot, unread, managers, now.getTime(), await dueTasks(sb, [...away.keys()], now.getTime())) : [];
  let plan: Alert[] = [];
  try { const { data, error } = await sb.from("system_settings").select("value").eq("key", PLAN_KEY).limit(1); if (error) throw error; plan = planAlerts(parsePlan(data?.[0]?.value).active, (log || []).map(readTouch).filter((t: Touch | null): t is Touch => !!t), rows, managers, new Set(away.keys()), now.getTime()); }
  catch (e) { console.error("Plano de venda:", (e as any)?.message || e); }
  let copy: Alert[] = [];
  try { const { data, error } = await sb.from("system_settings").select("value").eq("key", BACKUP_KEY).limit(1); if (error) throw error; copy = backupAlerts(data?.[0]?.value, managers, now.getTime()); } catch (e) { console.error("Cópia de segurança:", (e as any)?.message || e); }
  let cases: Alert[] = [];
  try { cases = warrantyAlerts(await loadOpenCases(sb), managers, now.getTime()); } catch (e) { console.error("Garantias:", (e as any)?.message || e); }
  let bills: Alert[] = [];
  try { bills = receivableAlerts(await loadOpenTitles(sb), managers, now.getTime()); } catch (e) { console.error("Contas a receber:", (e as any)?.message || e); }
  let sent = 0;
  for (const a of [...copy, ...bills, ...cases, ...plan, ...back, ...alertsFor(leads, contacts, sellers || [], now, managers, pool).filter((a) => !away.has(a.user_id) || managers.includes(a.user_id)), ...absent, ...(rot ? leavingAlert(careOf(leads, contacts, sellers || [], now, pool), sellers || [], rot, managers, now.getTime()) : []), ...week]) {
    await bell(sb, managers[0], a.user_id, a.title, a.message);
    sent++;
  }
  return { sent };
}
