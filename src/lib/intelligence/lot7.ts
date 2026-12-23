import { isMystery } from "../../../supabase/functions/_shared/mystery";
import type { MarginRow } from "./margin";
import { companyKey } from "./creditLimit";
import { phoneKey } from "./messages";
import { median, type Msg } from "./responseTimes";

const DAY = 86400_000;
/* ---------- Rendimento do estoque ---------- */
export interface Yield { sku: string; name: string; qty: number; invested: number; yearly: number; monthly: number; perReal: number; cover: number; excess: number; kind: "falta" | "repor" | "travado" | "ok" }
/** Quanto cada real parado em estoque devolve de lucro bruto por ano. Só entra produto com custo real e que vendeu no período. */
export function stockYield(margin: MarginRow[], stock: { sku: string; qty: number }[], days: number): { rows: Yield[]; invested: number; yearly: number; unknown: number; typical: number } {
  const key = (s: unknown) => String(s || "").trim().toUpperCase(), qty = new Map<string, number>(), base: Yield[] = []; let unknown = 0;
  for (const s of stock) if (key(s.sku)) qty.set(key(s.sku), Math.max(0, Number(s.qty) || 0));
  for (const m of margin) {
    if (!(m.custo > 0) || !(m.unidades > 0) || !(m.receita > 0)) continue;
    const q = qty.get(key(m.sku)); if (q === undefined) { unknown++; continue; }
    const yearly = ((m.receita - m.custo) * 365) / days, invested = q * (m.custo / m.unidades), cover = q / (m.unidades / days);
    base.push({ sku: m.sku, name: m.nome || m.sku, qty: q, invested, yearly, monthly: yearly / 12, perReal: invested > 0 ? yearly / invested : 0, cover, excess: cover > 180 ? invested * (1 - 180 / cover) : 0, kind: "ok" });
  }
  const typical = median(base.filter((r) => r.invested > 0).map((r) => r.perReal)) ?? 0;
  for (const r of base) r.kind = r.qty <= 0 ? "falta" : r.cover > 270 ? "travado" : r.cover < 45 && r.yearly > 0 && r.perReal >= typical ? "repor" : "ok";
  return { rows: base, invested: base.reduce((a, r) => a + r.invested, 0), yearly: base.reduce((a, r) => a + r.yearly, 0), unknown, typical };
}

/* ---------- Dependência ---------- */
export interface Slice { name: string; value: number; pct: number }
export interface Dependence { id: string; label: string; top: Slice[]; count: number; half: number; first: number; five: number; before: number | null; monthly: number; level: "alta" | "media" | "baixa" }
const LIMITS: Record<string, [number, number]> = { cliente: [10, 5], produto: [15, 8], vendedor: [50, 35], canal: [60, 45], estado: [60, 45] };
/** Quanto do faturamento de 12 meses depende dos maiores de cada grupo. before = a parte do mesmo líder no ano anterior. */
export function dependence(id: string, label: string, rows: { group: string; name?: string; value: number; date?: string }[], now = new Date(), complete = true): Dependence | null {
  const day = (n: number) => new Date(now.getTime() - n * DAY).toISOString().slice(0, 10), y1 = day(365), y2 = day(730), cur = new Map<string, Slice>(), old = new Map<string, number>(); let total = 0, oldTotal = 0;
  for (const r of rows) { if (!r.group || !(r.value > 0)) continue; if (!r.date || r.date > y1) { const s = cur.get(r.group) ?? { name: r.name || r.group, value: 0, pct: 0 }; s.value += r.value; cur.set(r.group, s); total += r.value; } else if (r.date > y2) { old.set(r.group, (old.get(r.group) || 0) + r.value); oldTotal += r.value; } }
  if (!total) return null;
  const list = [...cur].map(([k, s]) => ({ k, ...s, pct: (s.value / total) * 100 })).sort((a, b) => b.value - a.value); let half = 0, sum = 0; for (const s of list) { half++; sum += s.pct; if (sum >= 50) break; }
  const first = list[0].pct, five = list.slice(0, 5).reduce((a, s) => a + s.pct, 0), [high, mid] = LIMITS[id] ?? [50, 35], wide = id === "cliente" || id === "produto";
  return { id, label, top: list.slice(0, 5).map(({ name, value, pct }) => ({ name, value, pct })), count: list.length, half, first, five, before: complete && oldTotal > 0 ? ((old.get(list[0].k) || 0) / oldTotal) * 100 : null, monthly: list[0].value / 12, level: first >= high || (wide && five >= 40) ? "alta" : first >= mid || (wide && five >= 25) ? "media" : "baixa" };
}

/* ---------- Escala de atendimento ---------- */
export const BANDS: [number, number, string][] = [[0, 8, "antes das 8h"], [8, 10, "8h às 10h"], [10, 12, "10h às 12h"], [12, 14, "12h às 14h"], [14, 16, "14h às 16h"], [16, 18, "16h às 18h"], [18, 24, "depois das 18h"]];
export interface Slot { day: number; band: number; turns: number; perDay: number; wait: number | null; late: number; people: number }
/** Cada vez que o cliente escreve e fica esperando uma pessoa conta uma vez. Quando só o robô respondeu, a vez não entra: não faltou gente. */
export function staffing(msgs: Msg[], now = new Date(), limit = 30): { slots: Slot[]; turns: number; late: number; robot: number; worst: Slot[] } {
  const br = (iso: string) => { const d = new Date(Date.parse(iso) - 3 * 3600_000); return { day: d.getUTCDay(), band: BANDS.findIndex(([a, b]) => d.getUTCHours() >= a && d.getUTCHours() < b), date: d.toISOString().slice(0, 10) }; };
  const by = new Map<string, Msg[]>(), waits = new Map<string, number[]>(), people = new Map<string, Set<string>>(), dates = new Map<number, Set<string>>(); let robot = 0;
  for (const m of msgs) { (by.get(m.conversation_id) ?? by.set(m.conversation_id, []).get(m.conversation_id)!).push(m); const b = br(m.created_at); (dates.get(b.day) ?? dates.set(b.day, new Set()).get(b.day)!).add(b.date); if (m.direction === "out" && m.sent_by) { const k = `${b.day}-${b.band}`; (people.get(k) ?? people.set(k, new Set()).get(k)!).add(`${b.date}|${m.sent_by}`); } }
  for (const list of by.values()) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at)); let start = "", bot = false;
    const close = (end: number | null) => { if (!start) return; const from = Date.parse(start), b = br(start); if (end === null || end - from > 3 * DAY) { if (bot) robot++; else if (now.getTime() - from >= limit * 60_000) push(b, Math.min(3 * DAY, now.getTime() - from)); } else push(b, end - from); start = ""; bot = false; };
    const push = (b: { day: number; band: number }, ms: number) => { const k = `${b.day}-${b.band}`; (waits.get(k) ?? waits.set(k, []).get(k)!).push(ms / 60_000); };
    for (const m of list) { if (m.direction === "in") { if (start && bot) close(null); start ||= m.created_at; } else if (m.sent_by) close(Date.parse(m.created_at)); else if (start) bot = true; }
    close(null);
  }
  const slots = [...waits].map(([k, w]): Slot => { const [day, band] = k.split("-").map(Number), n = Math.max(1, dates.get(day)?.size || 1); return { day, band, turns: w.length, perDay: w.length / n, wait: median(w), late: w.filter((x) => x > limit).length, people: (people.get(k)?.size || 0) / n }; });
  return { slots, turns: slots.reduce((a, s) => a + s.turns, 0), late: slots.reduce((a, s) => a + s.late, 0), robot, worst: slots.filter((s) => s.turns >= 10 && s.late / s.turns >= 0.2).sort((a, b) => b.late - a.late).slice(0, 3) };
}

/* ---------- Origem dos contatos ---------- */
export interface CrmLead { id: string; full_name: string; company: string | null; phone: string | null; email: string | null; cnpj: string | null; source: string; tags: string[] | null; created_at: string }
export interface SourceRow { source: string; contacts: number; ready: number; bought: number; pct: number | null; value: number; days: number | null; client: number; blind: number }
const SOURCE: Record<string, string> = { whatsapp: "WhatsApp", magento: "Site", pdv: "PDV", import: "Lista importada", manual: "Cadastro manual" };
export const sourceOf = (c: Pick<CrmLead, "source" | "tags">) => (c.tags?.includes("Empresa nova") ? "Empresas recém-abertas" : c.tags?.includes("Licitação") ? "Licitações" : c.tags?.some((t) => t.startsWith("Parceiro: ")) ? "Parceiros cadastrados" : SOURCE[c.source] || c.source || "Não informado");
/** De cada origem, quantos contatos novos viraram venda depois de entrar no CRM. Quem já comprava antes fica separado, para não inflar. */
export function leadSources(leads: CrmLead[], sales: { name: string; phone: string; email: string; date: string; value: number }[], now = new Date(), wait = 30): SourceRow[] {
  const by = new Map<string, { date: string; value: number }[]>(), put = (k: string, s: { date: string; value: number }) => { (by.get(k) ?? by.set(k, []).get(k)!).push(s); };
  for (const s of sales) { const p = phoneKey(s.phone), n = companyKey(s.name), x = { date: s.date.slice(0, 10), value: s.value }; if (p.length === 8) put(`p${p}`, x); if (s.email) put(`e${s.email.trim().toLowerCase()}`, x); if (n) put(`n${n}`, x); }
  const out = new Map<string, SourceRow & { gaps: number[] }>(), ready = new Date(now.getTime() - wait * DAY).toISOString();
  for (const c of leads) {
    if (isMystery(c.phone)) continue;
    const k = sourceOf(c), r = out.get(k) ?? { source: k, contacts: 0, ready: 0, bought: 0, pct: null, value: 0, days: null, client: 0, blind: 0, gaps: [] }; out.set(k, r); r.contacts++;
    const p = phoneKey(c.phone), keys = [p.length === 8 && `p${p}`, c.email && `e${c.email.trim().toLowerCase()}`, c.cnpj && companyKey(c.company || c.full_name) && `n${companyKey(c.company || c.full_name)}`].filter(Boolean) as string[];
    if (!keys.length) { r.blind++; continue; }
    // A mesma venda pode ser achada por telefone e por e-mail: usa o mesmo objeto para contar uma vez.
    const mine = [...new Set(keys.flatMap((x) => by.get(x) || []))], at = new Date(Date.parse(c.created_at) - 3 * 3600_000).toISOString().slice(0, 10);
    if (mine.some((s) => s.date < at)) { r.client++; continue; }
    const after = mine.filter((s) => s.date >= at); r.value += after.reduce((a, s) => a + s.value, 0);
    if (c.created_at > ready) continue; r.ready++; if (after.length) { r.bought++; r.gaps.push((Date.parse(after.map((s) => s.date).sort()[0]) - Date.parse(at)) / DAY); }
  }
  return [...out.values()].map(({ gaps, ...r }) => ({ ...r, pct: r.ready ? (r.bought / r.ready) * 100 : null, days: median(gaps) })).sort((a, b) => b.value - a.value || b.contacts - a.contacts);
}

/* ---------- Acompanhar licitação ---------- */
export const TENDER = "Licitação: ";
/** Dois dias antes do prazo, às 9h de Brasília. Se já passou, daqui a uma hora, e nunca depois do prazo. */
export function tenderReminder(until: string, now = new Date()): string {
  const end = Date.parse(until), soon = now.getTime() + 3600_000; if (Number.isNaN(end)) return new Date(now.getTime() + DAY).toISOString();
  const d = new Date(end - 3 * 3600_000 - 2 * DAY), at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
  return new Date(Math.min(Math.max(at, soon), Math.max(end - 3600_000, now.getTime()))).toISOString();
}
export const RESULTS = ["Ganhamos", "Perdemos", "Desistimos"] as const;
export const tenderResult = (d: string | null | undefined) => RESULTS.find((r) => String(d || "").includes(`Resultado: ${r}`)) ?? null;
export const tenderLink = (d: string | null | undefined) => String(d || "").match(/https:\/\/pncp\.gov\.br\/app\/editais\/\d{14}\/\d{4}\/\d+/)?.[0] ?? "";
