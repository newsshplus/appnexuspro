// Carrinho sorteado que ninguém atendeu passa para outra pessoa. Cliente que já tem vendedor nunca muda de mãos. Nada é enviado ao cliente.
import { saveAutoContacts } from "./auto-contacts.ts";
import { trackStock } from "./back-stock.ts";
import { knownOwner, type CartOwners } from "./cart-owner.ts";
import { drawSeller } from "./draw.ts";
import { CONTACT_ACTION, type Purchase } from "./recovery.ts";
import { isHoliday } from "./holidays.ts";
import { AUTO_KEY, awayUntil, bell, readRotation, readSeen, seenLately, type Rotation } from "./rotation.ts";
import { businessMinutes, loadHours, type Hours } from "./seller-metrics.ts";
import { codesOf, readTouch } from "./touches.ts";

export const DRAW_ACTION = "carrinho_sorteado", MAX_PEOPLE = 3, /** Repasses por pessoa em cada rodada, para ninguém receber tudo de uma vez. */ PER_ROUND = 10;
const DAY = 86_400_000, WHERE = "Veja em Inteligência Comercial > Inteligência de Vendas > Vender mais > Carrinhos prioritários.";
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }), many = (n: number) => `${n} ${n === 1 ? "carrinho" : "carrinhos"}`;
export interface Draw { cart: string; user: string; value: number }
/** `by` é quem grava: o banco só deixa a tela gravar no próprio nome. */
export const drawRow = (cart: string, user: string, by = user, end = false) => ({ user_id: by, action: DRAW_ACTION, details: JSON.stringify({ k: cart, u: user, ...(end ? { end: 1 } : {}) }), page: "automatico" });
async function pages(q: (a: number, b: number) => PromiseLike<{ data: any[] | null; error: any }>): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < 15; i++) { const { data, error } = await q(i * 1000, i * 1000 + 999); if (error) throw error; out.push(...(data || [])); if ((data || []).length < 1000) break; }
  return out;
}
const managersOf = async (sb: any): Promise<string[]> => { const { data } = await sb.from("user_roles").select("user_id").eq("role", "admin").limit(20); return [...new Set((data || []).map((a: any) => String(a.user_id)))] as string[]; };
const group = (l: Draw[]) => { const m = new Map<string, Draw[]>(); for (const d of l) (m.get(d.user) ?? m.set(d.user, []).get(d.user)!).push(d); return m; };
const total = (l: { value: number }[]) => brl(l.reduce((a, d) => a + d.value, 0));

/** Grava o sorteio e avisa quem recebeu: sem o aviso, o prazo correria sem a pessoa saber. */
export async function saveDraws(sb: any, draws: Draw[]): Promise<void> {
  if (!draws.length) return;
  for (let i = 0; i < draws.length; i += 200) { const { error } = await sb.from("activity_logs").insert(draws.slice(i, i + 200).map((d) => drawRow(d.cart, d.user))); if (error) throw error; }
  const [boss] = await managersOf(sb); if (!boss) return;
  for (const [user, l] of group(draws)) await bell(sb, boss, user, "Novos carrinhos para você", `Você recebeu ${many(l.length)} do site por sorteio, somando ${total(l)}. Fale com ${l.length === 1 ? "o cliente" : "os clientes"} por WhatsApp, ligação ou e-mail; sem contato, o carrinho pode passar para outra pessoa. ${WHERE}`);
}

interface Turn { users: Set<string>; user: string; at: number; end: boolean }
interface Waiting { cart: any; turn: Turn; /** Quando o prazo vence. null = não gira mais. */ due: number | null }
/** Fim do prazo em horário comercial, sem contar feriado nacional. */
export function dueAt(from: number, minutes: number, hours: Hours): number {
  let lo = from, hi = from + 60 * DAY; if (businessMinutes(new Date(lo), new Date(hi), hours, isHoliday) < minutes) return hi;
  while (hi - lo > 30_000) { const mid = (lo + hi) / 2; if (businessMinutes(new Date(from), new Date(mid), hours, isHoliday) >= minutes) hi = mid; else lo = mid; }
  return hi;
}
/** Carrinhos sorteados que ainda estão com a pessoa do sorteio e sem nenhum contato. */
async function waitingCarts(sb: any, rot: Rotation, now: number, only: (w: Waiting) => boolean): Promise<Waiting[]> {
  const logs = await pages((a, b) => sb.from("activity_logs").select("id,details,created_at").eq("action", DRAW_ACTION).gte("created_at", new Date(now - 31 * DAY).toISOString()).order("created_at").order("id").range(a, b));
  const hist = new Map<string, Turn>();
  for (const l of logs.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
    let d: any; try { d = JSON.parse(l.details); } catch { continue; } if (!d?.k || !d.u) continue;
    const h = hist.get(d.k) ?? { users: new Set<string>(), user: "", at: 0, end: false }; h.users.add(d.u); h.user = d.u; h.at = Date.parse(l.created_at); h.end = !!d.end; hist.set(d.k, h);
  }
  const ids = [...hist.keys()]; if (!ids.length) return [];
  const hours = await loadHours(sb), day = Math.max(60, ...Object.values(hours).filter((h) => h.open).map((h) => h.closes - h.opens)), due = (t: Turn) => (t.end ? null : awayUntil(rot, t.user, now) ? now : dueAt(t.at, rot.days * day, hours));
  let list: Waiting[] = [];
  for (let i = 0; i < ids.length; i += 100) { const { data, error } = await sb.from("abandoned_carts").select("id,customer_email,phone,total_value,updated_at,recovered_at,assigned_seller_id").in("id", ids.slice(i, i + 100)); if (error) throw error; for (const c of data || []) { const turn = hist.get(c.id)!; if (!c.recovered_at && c.assigned_seller_id === turn.user && now - Date.parse(c.updated_at) <= 30 * DAY) list.push({ cart: c, turn, due: due(turn) }); } }
  list = list.filter(only); if (!list.length) return [];
  // Qualquer contato com o cliente depois do carrinho, em qualquer tela, segura o carrinho com quem está.
  const log = await pages((a, b) => sb.from("activity_logs").select("id,user_id,details,created_at").eq("action", CONTACT_ACTION).gte("created_at", new Date(now - 31 * DAY).toISOString()).order("id").range(a, b)), last = new Map<string, number>();
  for (const l of log) { const t = readTouch(l); if (t?.at) for (const c of t.codes) last.set(c, Math.max(last.get(c) || 0, t.at)); }
  const sent = new Set<string>();
  for (let i = 0; i < list.length; i += 100) { const { data, error } = await sb.from("cart_recovery_log").select("cart_id").in("cart_id", list.slice(i, i + 100).map((w) => w.cart.id)); if (error) throw error; for (const x of data || []) sent.add(x.cart_id); }
  return list.filter(({ cart: c }) => !sent.has(c.id) && !codesOf({ email: c.customer_email || "", phone: c.phone || "" }).some((k) => (last.get(k) || 0) >= Date.parse(c.updated_at)));
}
export interface Deadline { /** null = já passou por quem podia atender e espera o gestor. */ due: number | null; people: number }
/** Até quando cada carrinho sorteado fica com a pessoa. `user` nulo = todos, para o administrador. */
export async function cartDeadlines(sb: any, user: string | null, now = Date.now()): Promise<Record<string, Deadline>> {
  const rot = await readRotation(sb); if (!rot.days) return {};
  return Object.fromEntries((await waitingCarts(sb, rot, now, (w) => !user || w.turn.user === user)).map((w) => [w.cart.id, { due: w.due, people: w.turn.users.size }]));
}

export async function passCarts(sb: any, owners: CartOwners, now = Date.now()): Promise<{ moved: number; stuck: number; waiting: number }> {
  const none = { moved: 0, stuck: 0, waiting: 0 }, rot = await readRotation(sb); if (!rot.days) return none;
  const late = await waitingCarts(sb, rot, now, (w) => w.due !== null && w.due <= now); if (!late.length) return none;
  // Só recebe quem abriu a lista de clientes nos últimos dias: passar para quem não usa o sistema não atende ninguém.
  const seen = await readSeen(sb), got: Draw[] = [], gone: Draw[] = [], stuck: Draw[] = [], count = new Map<string, number>(); let waiting = 0;
  for (const { cart: c, turn: h } of late) {
    if (got.length + stuck.length >= 40) break;
    const value = Number(c.total_value) || 0, free = owners.pool.filter((id) => !h.users.has(id));
    if (!owners.pool.length || (await knownOwner(sb, owners, c.customer_email || ""))) continue;
    const ready = free.filter((id) => seenLately(seen, id, now) && (count.get(id) || 0) < PER_ROUND);
    if (h.users.size < MAX_PEOPLE && free.length && !ready.length) { waiting++; continue; }
    const next = h.users.size >= MAX_PEOPLE ? null : drawSeller(ready);
    if (!next) {
      // Todos já tentaram: para de girar e o gestor decide. Se a pessoa só está ausente, espera ela voltar.
      if (awayUntil(rot, h.user, now)) continue;
      const { error } = await sb.from("activity_logs").insert(drawRow(c.id, h.user, h.user, true)); if (error) throw error; stuck.push({ cart: c.id, user: h.user, value }); continue;
    }
    // Só muda se continua com a mesma pessoa: o gestor ou outra rodada pode ter mexido agora.
    const { data, error } = await sb.from("abandoned_carts").update({ assigned_seller_id: next }).eq("id", c.id).eq("assigned_seller_id", h.user).is("recovered_at", null).select("id"); if (error) throw error; if (!data?.length) continue;
    count.set(next, (count.get(next) || 0) + 1); gone.push({ cart: c.id, user: h.user, value }); got.push({ cart: c.id, user: next, value });
  }
  await saveDraws(sb, got);
  const bosses = await managersOf(sb), term = `${rot.days} ${rot.days === 1 ? "dia útil" : "dias úteis"}`;
  if (bosses[0]) {
    for (const [user, l] of group(gone)) if (!awayUntil(rot, user, now)) await bell(sb, bosses[0], user, "Carrinhos passados adiante", `${many(l.length)} que estava${l.length === 1 ? "" : "m"} com você ${l.length === 1 ? "passou" : "passaram"} para outra pessoa: ${term} sem contato registrado.`);
    const text = [gone.length ? `${many(gone.length)} sem contato, somando ${total(gone)}, ${gone.length === 1 ? "passou" : "passaram"} para outra pessoa.` : "", stuck.length ? `${many(stuck.length)}, somando ${total(stuck)}, já ${stuck.length === 1 ? "passou" : "passaram"} por quem podia atender e ${stuck.length === 1 ? "continua" : "continuam"} sem contato: decida quem assume.` : ""].filter(Boolean).join(" ");
    if (text) for (const b of bosses) await bell(sb, bosses[0], b, "Carrinhos sorteados sem contato", `${text} ${WHERE}`);
  }
  return { moved: got.length, stuck: stuck.length, waiting };
}

export const OLD_CARTS_KEY = "sales_old_carts";
/** Uma única vez: carrinhos que já tinham vendedor antes de existir o registro do sorteio entram no prazo, contado a partir de agora. */
export async function enrollOldCarts(sb: any, owners: CartOwners, now = Date.now()): Promise<number> {
  const { data: done, error: e } = await sb.from("system_settings").select("value").eq("key", OLD_CARTS_KEY).limit(1); if (e) throw e;
  const rot = await readRotation(sb); if (done?.length || !rot.days || !owners.sellers.length) return 0;
  const team = new Set(owners.sellers.map((s) => s.user_id)), since = new Date(now - 30 * DAY).toISOString();
  const [carts, logs] = await Promise.all([
    pages((a, b) => sb.from("abandoned_carts").select("id,customer_email,total_value,assigned_seller_id").eq("source_type", "quote").is("recovered_at", null).not("assigned_seller_id", "is", null).gte("updated_at", since).order("id").range(a, b)),
    pages((a, b) => sb.from("activity_logs").select("id,details").eq("action", DRAW_ACTION).order("id").range(a, b)),
  ]);
  const known = new Set(logs.map((l) => { try { return JSON.parse(l.details).k; } catch { return ""; } })), list: Draw[] = [], open = carts.filter((c) => team.has(c.assigned_seller_id) && !known.has(c.id));
  // Cliente que já compra com um vendedor continua fora do repasse.
  for (let i = 0; i < open.length; i += 10) for (const c of await Promise.all(open.slice(i, i + 10).map(async (c) => ((await knownOwner(sb, owners, c.customer_email || "")) ? null : c)))) if (c) list.push({ cart: c.id, user: c.assigned_seller_id, value: Number(c.total_value) || 0 });
  // Tudo de uma vez: ou entram todos, ou a próxima rodada tenta de novo.
  if (list.length) { const { error } = await sb.from("activity_logs").insert(list.map((d) => drawRow(d.cart, d.user))); if (error) throw error; }
  const { error } = await sb.from("system_settings").upsert({ key: OLD_CARTS_KEY, value: JSON.stringify({ at: new Date(now).toISOString(), carts: list.length }) }, { onConflict: "key" }); if (error) throw error;
  const bosses = await managersOf(sb), term = `${rot.days} ${rot.days === 1 ? "dia útil" : "dias úteis"}`;
  if (bosses[0] && list.length) {
    for (const [user, l] of group(list)) if (!awayUntil(rot, user, now)) await bell(sb, bosses[0], user, "Seus carrinhos agora têm prazo", `Você tem ${many(l.length)} do site, somando ${total(l)}. A partir de agora, o prazo é de ${term} para falar com ${l.length === 1 ? "o cliente" : "cada cliente"}; sem contato, o carrinho pode passar para outra pessoa. ${WHERE}`);
    for (const b of bosses) await bell(sb, bosses[0], b, "Carrinhos antigos entraram no prazo", `${many(list.length)}, somando ${total(list)}, ${list.length === 1 ? "entrou" : "entraram"} no repasse automático com ${term} para o primeiro contato. ${WHERE}`);
  }
  return list.length;
}

/** Registro dos contatos e repasse, nesta ordem: só passa adiante depois de saber quem já falou com o cliente. O resultado fica no Diagnóstico. */
export async function runAuto(sb: any, owners: () => Promise<CartOwners> | CartOwners, now = Date.now(), sales: Purchase[] = []): Promise<void> {
  let contacts = 0, r = { moved: 0, stuck: 0, waiting: 0 }, error = "";
  try { contacts = await saveAutoContacts(sb, now, sales); const o = await owners(); await enrollOldCarts(sb, o, now); r = await passCarts(sb, o, now); } catch (e) { error = String((e as any)?.message || e).slice(0, 200); console.error("Contatos automáticos e repasse:", error); }
  try { await trackStock(sb, now); } catch (e) { console.error("Volta de estoque:", (e as any)?.message || e); }
  let before: any = {}; try { const { data } = await sb.from("system_settings").select("value").eq("key", AUTO_KEY).limit(1); before = JSON.parse(data?.[0]?.value || "{}") || {}; } catch { /* sem situação anterior */ }
  // Avisa só quando começa a falhar, não a cada rodada.
  if (error && !before.error) try { const bosses = await managersOf(sb); for (const b of bosses) await bell(sb, bosses[0], b, "Registro automático de contatos parou", "Os contatos feitos pelo sistema não foram registrados e nenhum carrinho passou adiante nesta rodada. O motivo está em Painel Admin > Diagnóstico."); } catch (e) { console.error("Aviso de falha não enviado:", (e as any)?.message || e); }
  try { await sb.from("system_settings").upsert({ key: AUTO_KEY, value: JSON.stringify({ at: new Date(now).toISOString(), contacts, ...r, error }) }, { onConflict: "key" }); } catch (e) { console.error("Situação do registro automático não gravada:", (e as any)?.message || e); }
}
