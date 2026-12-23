// Plano de venda: um valor, um prazo e os clientes com quem falar. Só lê vendas e metas. Guarda códigos de cliente, nunca nome, e-mail ou telefone.
import { isHoliday } from "./holidays.ts";
import { HORIZON, buyersOf, dayOf, leadCode, reached, type Purchase } from "./recovery.ts";
import { codesOf, type Touch } from "./touches.ts";

export const PLAN_KEY = "sales_plan", MAX_MEMBERS = 600, MIN_EVENTS = 5;
const DAY = 86_400_000, iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
/** `p`: chance de comprar dentro do prazo do plano, pelo histórico. `v`: valor de costume da compra. `s`: usuário responsável. */
export interface Member { c: string[]; p: number; v: number; a: string; s?: string }
export interface Plan { id: string; from: string; to: string; goal: number; pace: number; perDay: number; members: Member[] }
export interface Side { people: number; bought: number; expected: number; revenue: number }
export type PlanVerdict = "cedo" | "acima" | "igual" | "abaixo";
export interface Progress { sold: number; day: number; days: number; workLeft: number; needPerDay: number; soldPerDay: number; contacted: number; pending: number; today: number; touched: Side; quiet: Side; verdict: PlanVerdict; ended: boolean }
export interface PastPlan { id: string; from: string; to: string; goal: number; sold: number; members: number; touched: Side; verdict: PlanVerdict }
export interface PlanStore { active: Plan | null; past: PastPlan[] }
export const NO_PLAN: PlanStore = { active: null, past: [] };

/** Dias em que se trabalha: segunda a sexta, sem feriado nacional. */
export function workDays(from: string, to: string): string[] { const out: string[] = []; for (let d = dayOf(from); d <= dayOf(to); d++) { const s = iso(d), w = new Date(d * DAY).getUTCDay(); if (w > 0 && w < 6 && !isHoliday(s)) out.push(s); } return out; }
export const span = (from: string, to: string): number => dayOf(to) - dayOf(from) + 1;
/** A chance é medida em 30 dias. Em prazo menor, cabe menos compra. */
export const chanceIn = (p30: number, days: number): number => 1 - Math.pow(1 - Math.min(0.99, Math.max(0, p30)), Math.min(days, HORIZON) / HORIZON);

export interface Pace { mean: number; low: number; high: number; n: number; lastYear: number | null }
/** O que a loja vendeu nas últimas vezes em que se passou o mesmo número de dias. null com menos de 4 períodos. */
export function paceOf(daily: { date: string; value: number }[], days: number, today: string): Pace | null {
  const end = dayOf(today) - 1, by = new Map<number, number>(); let first = Infinity;
  for (const d of daily) { const k = dayOf(d.date); by.set(k, (by.get(k) || 0) + d.value); if (d.value > 0) first = Math.min(first, k); }
  const sum = (to: number) => { let v = 0; for (let d = to - days + 1; d <= to; d++) v += by.get(d) || 0; return v; }, list: number[] = [];
  for (let i = 0; i < 8; i++) { const to = end - i * days; if (to - days + 1 < first) break; list.push(sum(to)); }
  if (list.length < 4) return null;
  // Mesmo período do ano passado: 364 dias atrás cai no mesmo dia da semana.
  const ly = dayOf(today) - 364; return { mean: list.reduce((a, b) => a + b, 0) / list.length, low: Math.min(...list), high: Math.max(...list), n: list.length, lastYear: ly >= first ? sum(ly + days - 1) : null };
}

export type Reachable = "ritmo" | "possivel" | "puxado" | "nao_fecha" | "sem_lista";
export interface Effort { gap: number; people: number; expected: number; low: number; high: number; ticket: number; /** Compras além do costume para cobrir o que falta. */ extra: number; rate: number; level: Reachable }
/** Quanto a lista precisa render além do costume para cobrir o que o ritmo não traz. */
export function effortOf(goal: number, pace: number, members: Member[]): Effort {
  const gap = Math.max(0, goal - pace), n = members.length, hits = members.reduce((a, m) => a + m.p, 0), expected = members.reduce((a, m) => a + m.p * m.v, 0), ticket = hits ? expected / hits : 0, extra = ticket ? Math.ceil(gap / ticket - 1e-9) : 0, rate = n ? extra / n : 0, [low, high] = rangeOf(members);
  return { gap, people: n, expected, low, high, ticket, extra, rate, level: !gap ? "ritmo" : !n || !ticket ? "sem_lista" : rate <= 0.05 ? "possivel" : rate <= 0.12 ? "puxado" : "nao_fecha" };
}
/** Faixa de 80% do que a lista rende sem esforço novo, sorteando cada cliente 2.000 vezes. A semente é fixa: a tela não muda sozinha. */
export function rangeOf(members: Member[], runs = 2000): [number, number] {
  if (!members.length) return [0, 0];
  let s = 1234567; const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const all = Array.from({ length: runs }, () => members.reduce((a, m) => a + (rnd() < m.p ? m.v : 0), 0)).sort((a, b) => a - b); return [all[Math.floor(runs * 0.1)], all[Math.floor(runs * 0.9)]];
}
/** Quem entra: maior valor esperado primeiro, até o que a equipe consegue contatar no prazo. */
export const pickMembers = (list: Member[], room: number): Member[] => [...list].filter((m) => m.p > 0 && m.v > 0 && m.c.length).sort((a, b) => b.p * b.v - a.p * a.v).slice(0, Math.min(room, MAX_MEMBERS));

/** Primeiro contato de cada cliente do plano. Quem recusou também conta: deixar de fora só os "não" inflaria o resultado. Repassar ou marcar retorno ainda não é contato. */
function firstTouch(plan: Plan, touches: Touch[]): Map<Member, number> {
  const a = dayOf(plan.from), b = dayOf(plan.to), by = new Map<string, number>(), out = new Map<Member, number>();
  for (const t of touches) if ((reached(t.how) || (t.how === "sem_interesse" && t.reason !== "contato_errado")) && t.day >= a && t.day <= b) for (const c of t.codes) by.set(c, Math.min(by.get(c) ?? Infinity, t.day));
  for (const m of plan.members) { const d = Math.min(...m.c.map((c) => by.get(c) ?? Infinity)); if (Number.isFinite(d)) out.set(m, d); }
  return out;
}
/** Quem recusou ou tem contato errado não volta para a fila. */
const refusedCodes = (plan: Plan, touches: Touch[]) => new Set(touches.filter((t) => t.how === "sem_interesse" && t.day >= dayOf(plan.from)).flatMap((t) => t.codes));

/** Com clientes sem contato em número suficiente, eles são a medida: mês fraco ou forte atinge os dois lados e não vira mérito nem culpa do contato. */
export function verdictFor(t: Side, q: Side): PlanVerdict {
  if (t.expected < MIN_EVENTS) return "cedo"; let z = (t.bought - t.expected) / Math.sqrt(t.expected);
  if (q.expected >= MIN_EVENTS) { const n = t.bought + q.bought, s = t.expected / (t.expected + q.expected); if (n < 2 * MIN_EVENTS) return "cedo"; z = (t.bought - n * s) / Math.sqrt(n * s * (1 - s)); }
  return z >= 1.96 ? "acima" : z <= -1.96 ? "abaixo" : "igual";
}

/**
 * Andamento. A comparação separa os dias antes e depois do contato de cada cliente: quem ainda não foi contatado serve de medida para quem foi.
 * O esperado soma a chance de cada dia até a primeira compra, então contatar tarde não favorece nem prejudica a conta.
 */
export function progressOf(plan: Plan, touches: Touch[], rows: Purchase[], today: string, sold?: number): Progress {
  const a = dayOf(plan.from), b = dayOf(plan.to), now = Math.min(dayOf(today), b), days = b - a + 1, first = firstTouch(plan, touches), no = refusedCodes(plan, touches);
  const index = new Map<string, { days: number[]; values: number[] }>(); for (const x of buyersOf(rows.filter((r) => dayOf(r.date) >= a && dayOf(r.date) <= b)).values()) for (const c of [leadCode(x.key), ...codesOf(x)]) if (!index.has(c)) index.set(c, x);
  const touched: Side = { people: 0, bought: 0, expected: 0, revenue: 0 }, quiet: Side = { people: 0, bought: 0, expected: 0, revenue: 0 }; let pending = 0;
  for (const m of plan.members) {
    const t = first.get(m) ?? Infinity, x = m.c.map((c) => index.get(c)).find(Boolean), at = x ? Math.min(...x.days) : Infinity, rate = -Math.log(1 - Math.min(0.99, m.p)) / days, spent = (from: number, to: number) => x ? x.days.reduce((s, d, i) => s + (d >= from && d < to ? x.values[i] : 0), 0) : 0;
    quiet.people++; quiet.expected += rate * Math.max(0, Math.min(at, t - 1, now) - a + 1); if (at < t && at <= now) quiet.bought++; quiet.revenue += spent(a, t);
    if (t <= now) { touched.people++; if (at >= t) { touched.expected += rate * (Math.min(at, now) - t + 1); if (at <= now) touched.bought++; } touched.revenue += spent(t, Infinity); }
    else if (at > now && !m.c.some((c) => no.has(c))) pending++;
  }
  const total = sold ?? rows.reduce((s, r) => { const d = dayOf(r.date); return d >= a && d <= now ? s + r.value : s; }, 0), ended = dayOf(today) > b, left = ended ? 0 : workDays(today, plan.to).length, done = workDays(plan.from, iso(now)).length;
  return { sold: total, day: Math.min(days, Math.max(1, now - a + 1)), days, workLeft: left, needPerDay: left ? Math.max(0, plan.goal - total) / left : 0, soldPerDay: done ? total / done : 0, contacted: first.size, pending, today: left ? Math.min(pending, Math.ceil(pending / left)) : 0, touched, quiet, ended, verdict: verdictFor(touched, quiet) };
}
/** Clientes do plano ainda sem contato, sem compra e sem recusa, na ordem do plano. */
export function pendingMembers(plan: Plan, touches: Touch[], rows: Purchase[]): Member[] {
  const first = firstTouch(plan, touches), no = refusedCodes(plan, touches), a = dayOf(plan.from), got = new Set<string>(); for (const x of buyersOf(rows.filter((r) => dayOf(r.date) >= a)).values()) for (const c of [leadCode(x.key), ...codesOf(x)]) got.add(c);
  return plan.members.filter((m) => !first.has(m) && !m.c.some((c) => no.has(c) || got.has(c)));
}
export const closePlan = (s: PlanStore, p: Progress): PlanStore => (s.active ? { active: null, past: [{ id: s.active.id, from: s.active.from, to: s.active.to, goal: s.active.goal, sold: p.sold, members: s.active.members.length, touched: p.touched, verdict: p.verdict }, ...s.past].slice(0, 12) } : s);

export function parsePlan(raw: unknown): PlanStore { try { const d = JSON.parse(String(raw || "{}")) || {}; return { active: d.active?.from && d.active?.to && Array.isArray(d.active.members) ? d.active : null, past: Array.isArray(d.past) ? d.past : [] }; } catch { return NO_PLAN; } }
export const PLAN_TITLE = "Plano de venda";
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }), dm = (d: string) => d.split("-").reverse().slice(0, 2).join("/"), many = (n: number, a: string, b: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? a : b}`;
/** Aviso da manhã, em dia de trabalho: a cada responsável, quantos faltam; ao gestor, o andamento. Sem nome de cliente. */
export function planAlerts(plan: Plan | null, touches: Touch[], rows: Purchase[], managers: string[], away: Set<string>, now = Date.now()): { user_id: string; title: string; message: string }[] {
  const today = new Date(now - 3 * 3600_000).toISOString().slice(0, 10); if (!plan || today < plan.from) return [];
  const p = progressOf(plan, touches, rows, today);
  // O resultado só é avisado na manhã seguinte ao fim.
  if (p.ended) return dayOf(today) === dayOf(plan.to) + 1 ? managers.map((user_id) => ({ user_id, title: PLAN_TITLE, message: `O plano terminou: ${brl(p.sold)} vendidos de ${brl(plan.goal)}, com ${many(p.contacted, "cliente contatado", "clientes contatados")}. Veja o resultado e encerre em Vendas > Inteligência de Vendas > Hoje > Plano de venda.` })) : [];
  if (!workDays(today, today).length) return [];
  const left = pendingMembers(plan, touches, rows), mine = new Map<string, number>(); let loose = 0;
  for (const m of left) if (m.s && !managers.includes(m.s)) { if (!away.has(m.s)) mine.set(m.s, (mine.get(m.s) || 0) + 1); } else loose++;
  const boss = `Dia ${p.day} de ${p.days}: ${brl(p.sold)} vendidos de ${brl(plan.goal)}.${p.sold >= plan.goal ? " O valor já foi alcançado." : ` Faltam ${brl(plan.goal - p.sold)}, ou ${brl(p.needPerDay)} por dia de trabalho até ${dm(plan.to)}.`}${p.pending ? ` Falta falar com ${many(p.pending, "cliente", "clientes")}; hoje, ${p.today}.` : " Todos os clientes do plano já foram contatados."}${loose ? ` Sem vendedor da equipe: ${loose}.` : ""} Abra Vendas > Inteligência de Vendas > Hoje > Plano de venda.`;
  return [...managers.map((user_id) => ({ user_id, title: PLAN_TITLE, message: boss })), ...[...mine].map(([user_id, n]) => ({ user_id, title: PLAN_TITLE, message: `${many(n, "cliente seu do plano ainda está", "clientes seus do plano ainda estão")} sem contato. Hoje, fale com ${Math.ceil(n / p.workLeft)}, por e-mail ou ligação. O plano vai até ${dm(plan.to)}. Abra Vendas > Inteligência de Vendas > Hoje > Lista única.` }))];
}
