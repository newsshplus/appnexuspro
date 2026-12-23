// Métricas por vendedor (só leitura): ligações, tempo de resposta no WhatsApp em horário comercial, leads perdidos para o bolsão.
// Usado pelo resumo diário (daily-digest) e pelo painel de desempenho (seller-performance).
import { isHoliday } from "./holidays.ts";
const BR_OFFSET_MS = -3 * 3600_000; // Brasília, sem horário de verão

export type Window = { from: Date; to: Date };
export type SellerRow = {
  user_id: string; name: string;
  calls_out: number; calls_out_answered: number; calls_in_answered: number; talk_seconds: number;
  resp_count: number; resp_avg_min: number | null; resp_median_min: number | null; resp_unanswered: number;
  lost_to_pool: number; call_score_avg: number | null; calls_hostile_client: number;
};

/** Janela [00:00, 24:00) de um dia civil de Brasília. offsetDays=1 => ontem. */
export function brDayWindow(offsetDays = 1, now = new Date()): Window {
  const local = new Date(now.getTime() + BR_OFFSET_MS);
  const startLocalMs = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - offsetDays);
  const from = new Date(startLocalMs - BR_OFFSET_MS);
  return { from, to: new Date(from.getTime() + 86400_000) };
}

export type Hours = Record<number, { open: boolean; opens: number; closes: number }>; // weekday 1=seg..7=dom, minutos desde 00:00
const hm = (t: string) => { const [h, m] = String(t || "0:0").split(":"); return Number(h) * 60 + Number(m || 0); };

export async function loadHours(sb: any): Promise<Hours> {
  const hours: Hours = {};
  for (let d = 1; d <= 7; d++) hours[d] = { open: d <= 5, opens: 9 * 60, closes: 18 * 60 };
  try {
    const { data } = await sb.from("crm_business_hours").select("weekday,is_open,opens_at,closes_at");
    for (const r of data ?? []) hours[r.weekday] = { open: !!r.is_open, opens: hm(r.opens_at), closes: hm(r.closes_at) };
  } catch (_) { /* usa o padrão seg-sex 9–18 */ }
  return hours;
}

const localParts = (d: Date) => { const l = new Date(d.getTime() + BR_OFFSET_MS); return { day: Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()), wd: ((l.getUTCDay() + 6) % 7) + 1, min: l.getUTCHours() * 60 + l.getUTCMinutes() }; };
export const inBusinessHours = (d: Date, h: Hours) => { const p = localParts(d); const w = h[p.wd]; return !!w?.open && !isHoliday(new Date(p.day).toISOString().slice(0, 10)) && p.min >= w.opens && p.min < w.closes; };

/** Minutos de horário comercial entre a e b (ignora noites, fins de semana, folgas e feriados nacionais). */
export function businessMinutes(a: Date, b: Date, h: Hours): number {
  if (b <= a) return 0;
  let total = 0;
  const startDay = localParts(a).day, endDay = localParts(b).day;
  for (let day = startDay; day <= endDay && total < 100000; day += 86400_000) {
    const wd = ((new Date(day).getUTCDay() + 6) % 7) + 1;
    const w = h[wd]; if (!w?.open || isHoliday(new Date(day).toISOString().slice(0, 10))) continue;
    const dayOpen = day - BR_OFFSET_MS + w.opens * 60_000, dayClose = day - BR_OFFSET_MS + w.closes * 60_000;
    const s = Math.max(a.getTime(), dayOpen), e = Math.min(b.getTime(), dayClose);
    if (e > s) total += (e - s) / 60_000;
  }
  return total;
}

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export async function computeSellerMetrics(sb: any, win: Window) {
  const fromIso = win.from.toISOString(), toIso = win.to.toISOString();
  const hours = await loadHours(sb);
  const rows = new Map<string, SellerRow>();
  const names = new Map<string, string>();
  const { data: sellers } = await sb.from("seller_assignments").select("user_id,seller_name");
  for (const s of sellers ?? []) if (s.user_id) names.set(s.user_id, s.seller_name);
  const row = (id: string): SellerRow => {
    let r = rows.get(id);
    if (!r) { r = { user_id: id, name: names.get(id) || `Usuário ${id.slice(0, 6)}`, calls_out: 0, calls_out_answered: 0, calls_in_answered: 0, talk_seconds: 0, resp_count: 0, resp_avg_min: null, resp_median_min: null, resp_unanswered: 0, lost_to_pool: 0, call_score_avg: null, calls_hostile_client: 0 }; rows.set(id, r); }
    return r;
  };

  // 1) Ligações
  const missedCalls: { remote_party: string | null; assigned_user_id: string | null; started_at: string }[] = [];
  const { data: calls } = await sb.from("nexuspro_telephony_call_sessions")
    .select("id,assigned_user_id,direction,status,answered_at,started_at,duration_seconds,remote_party").gte("started_at", fromIso).lt("started_at", toIso).limit(5000);
  const callSeller = new Map<string, string>();
  for (const c of calls ?? []) {
    if (!c.assigned_user_id) continue;
    const r = row(c.assigned_user_id); callSeller.set(c.id, c.assigned_user_id);
    const talked = Number(c.duration_seconds) || 0;
    const answered = !!c.answered_at || talked > 0 || c.status === "completed";
    if (c.direction === "outbound") { r.calls_out++; if (answered) { r.calls_out_answered++; r.talk_seconds += talked; } }
    else if (c.direction === "inbound") {
      if (answered) { r.calls_in_answered++; r.talk_seconds += talked; }
      else if (c.status === "missed" || (c.status === "ringing" && Date.now() - Date.parse(c.started_at) > 120_000)) missedCalls.push({ remote_party: c.remote_party, assigned_user_id: c.assigned_user_id, started_at: c.started_at });
    }
  }
  // Notas da análise das ligações
  const ids = [...callSeller.keys()];
  const scores = new Map<string, number[]>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: ss } = await sb.from("nexuspro_telephony_call_summaries").select("call_session_id,analysis").in("call_session_id", ids.slice(i, i + 200));
    for (const s of ss ?? []) {
      const uid = callSeller.get(s.call_session_id); const a = s.analysis; if (!uid || !a) continue;
      const sc = Number(a.seller_score); if (Number.isFinite(sc) && sc > 0) (scores.get(uid) ?? scores.set(uid, []).get(uid)!).push(sc);
      if (a.client_hostile) row(uid).calls_hostile_client++;
    }
  }
  for (const [uid, xs] of scores) row(uid).call_score_avg = avg(xs);

  // 2) Tempo de resposta no WhatsApp (só horário comercial; só resposta humana conta)
  const { data: msgs } = await sb.from("whatsapp_messages").select("conversation_id,direction,created_at,sent_by")
    .gte("created_at", fromIso).lt("created_at", new Date(win.to.getTime() + 12 * 3600_000).toISOString()).order("conversation_id").order("created_at").limit(30000);
  const delays = new Map<string, number[]>();
  const pendingEnd: { conv: string; at: Date }[] = [];
  let curConv = ""; let pending: Date | null = null;
  const flush = () => { if (pending && curConv) pendingEnd.push({ conv: curConv, at: pending }); pending = null; };
  for (const m of msgs ?? []) {
    if (m.conversation_id !== curConv) { flush(); curConv = m.conversation_id; }
    const at = new Date(m.created_at);
    if (m.direction === "in") { if (!pending && at < win.to) pending = at; }
    else if (m.sent_by && pending) {
      if (inBusinessHours(pending, hours)) (delays.get(m.sent_by) ?? delays.set(m.sent_by, []).get(m.sent_by)!).push(businessMinutes(pending, at, hours));
      pending = null;
    }
  }
  flush();
  for (const [uid, xs] of delays) { const r = row(uid); r.resp_count = xs.length; r.resp_avg_min = avg(xs); r.resp_median_min = median(xs); }
  // Sem nenhuma resposta humana: atribui ao responsável atual da conversa
  const waiting = pendingEnd.filter((p) => inBusinessHours(p.at, hours));
  if (waiting.length) {
    const { data: convs } = await sb.from("whatsapp_conversations").select("id,assigned_to").in("id", waiting.map((w) => w.conv).slice(0, 500));
    const owner = new Map<string, string | null>((convs ?? []).map((c: any) => [c.id, c.assigned_to as string | null]));
    for (const w of waiting) { const o = owner.get(w.conv); if (o) row(o).resp_unanswered++; }
  }

  // 3) Leads perdidos por demora (foram para outro vendedor ou para o bolsão)
  let lostTotal = 0;
  try {
    const { data: esc } = await sb.from("whatsapp_escalation_log").select("from_user_id").gte("created_at", fromIso).lt("created_at", toIso).limit(5000);
    for (const e of esc ?? []) if (e.from_user_id) { row(e.from_user_id).lost_to_pool++; lostTotal++; }
  } catch (_) { /* tabela ainda não criada */ }
  try {
    const { data: ev } = await sb.from("crm_response_sla_events").select("previous_owner_id").eq("event_type", "pooled").gte("occurred_at", fromIso).lt("occurred_at", toIso).limit(5000);
    for (const e of ev ?? []) if (e.previous_owner_id) { row(e.previous_owner_id).lost_to_pool++; lostTotal++; }
  } catch (_) { /* sem SLA CRM */ }

  const list = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { window: { from: fromIso, to: toIso }, sellers: list, missed_calls: missedCalls, lost_total: lostTotal };
}

export const fmtMin = (m: number | null) => (m == null ? "—" : m < 1 ? "<1 min" : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}`);
export const fmtDur = (s: number) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };
