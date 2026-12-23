// Férias e folgas da equipe, e o prazo para um carrinho sorteado passar a outra pessoa. Guardado em system_settings, só o administrador altera.
export const ROTATION_KEY = "sales_rotation";
export const AUTO_KEY = "sales_auto_status";
export interface Away { from: string; to: string; /** Quem atende os clientes da pessoa nesse período. */ cover?: string }
export interface Rotation { away: Record<string, Away>; /** Dias úteis sem contato até passar adiante. 0 = não passa. */ days: number }
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function parseRotation(value: unknown): Rotation {
  let d: any = {}; try { d = JSON.parse(String(value || "{}")) || {}; } catch { /* texto estragado: vale o padrão */ }
  const away: Record<string, Away> = {};
  for (const [id, a] of Object.entries<any>(d.away || {})) if (DATE.test(a?.from) && DATE.test(a?.to) && a.from <= a.to) away[id] = { from: a.from, to: a.to, ...(typeof a.cover === "string" && a.cover && a.cover !== id ? { cover: a.cover } : {}) };
  const days = d.days === undefined ? 1 : Number(d.days); return { away, days: Number.isFinite(days) ? Math.max(0, Math.min(10, Math.round(days))) : 1 };
}
export async function readRotation(sb: any): Promise<Rotation> {
  const { data, error } = await sb.from("system_settings").select("value").eq("key", ROTATION_KEY).limit(1);
  if (error) throw error; return parseRotation(data?.[0]?.value);
}
/** Dia do calendário em Brasília. */
export const brDay = (now = Date.now()): string => new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
export const awayUntil = (r: Rotation, id: string, now = Date.now()): string | null => { const a = r.away[id], d = brDay(now); return a && a.from <= d && d <= a.to ? a.to : null; };
/** Quem cobre a pessoa hoje. Se quem cobre também está ausente, ninguém. */
export const coverOf = (r: Rotation, id: string, now = Date.now()): string => { const c = awayUntil(r, id, now) ? r.away[id].cover || "" : ""; return c && !awayUntil(r, c, now) ? c : ""; };
/** Ausentes que esta pessoa cobre hoje. */
export const coveredBy = (r: Rotation, user: string, now = Date.now()): string[] => Object.keys(r.away).filter((id) => coverOf(r, id, now) === user);
/** Quem voltou hoje: a ausência terminou ontem ou, na segunda, desde sábado. */
export const backToday = (r: Rotation, now = Date.now()): string[] => { const d = brDay(now), first = brDay(now - (new Date(`${d}T12:00:00Z`).getUTCDay() === 1 ? 2 : 1) * 86_400_000); return Object.entries(r.away).filter(([, a]) => a.to < d && a.to >= first).map(([id]) => id); };
export const brDate = (d: string): string => d.split("-").reverse().slice(0, 2).join("/");
/** Ausentes hoje. Sem conseguir ler, ninguém é tratado como ausente. */
export async function awayNow(sb: any, now = Date.now()): Promise<Map<string, string>> {
  try { const r = await readRotation(sb); return new Map(Object.keys(r.away).flatMap((id) => { const t = awayUntil(r, id, now); return t ? [[id, t] as [string, string]] : []; })); }
  catch (e) { console.error("Ausências não lidas:", (e as any)?.message || e); return new Map(); }
}
export async function bell(sb: any, sender: string, to: string, title: string, message: string): Promise<void> {
  const { data: n, error } = await sb.from("notifications").insert({ sender_id: sender, title, message, target_type: "specific" }).select("id").single();
  if (error) throw error;
  const { error: e2 } = await sb.from("notification_targets").insert({ notification_id: n.id, user_id: to });
  if (e2) { await sb.from("notifications").delete().eq("id", n.id); throw e2; }
}

/** Último dia em que cada vendedor abriu a lista de clientes: só código da pessoa e data. */
export const SEEN_KEY = "sales_seen", SEEN_DAYS = 7;
export type Seen = Record<string, string>;
export async function readSeen(sb: any): Promise<Seen> {
  const { data, error } = await sb.from("system_settings").select("value").eq("key", SEEN_KEY).limit(1); if (error) throw error;
  try { const d = JSON.parse(data?.[0]?.value || "{}"); return d && typeof d === "object" ? d : {}; } catch { return {}; }
}
/** Grava uma vez por dia. Falhar aqui não pode impedir a pessoa de ver a lista. */
export async function markSeen(sb: any, user: string, now = Date.now()): Promise<void> {
  try { const s = await readSeen(sb), d = brDay(now); if (s[user] === d) return; const { error } = await sb.from("system_settings").upsert({ key: SEEN_KEY, value: JSON.stringify({ ...s, [user]: d }) }, { onConflict: "key" }); if (error) throw error; }
  catch (e) { console.error("Último acesso não gravado:", (e as any)?.message || e); }
}
export const seenLately = (s: Seen, id: string, now = Date.now()): boolean => !!s[id] && s[id] >= brDay(now - SEEN_DAYS * 86_400_000);

/** Situação da última rodada do registro automático e do repasse, para o administrador. */
export function autoNote(raw: string | null | undefined, now = Date.now()): { status: "ok" | "warning" | "error"; text: string } {
  let s: any; try { s = JSON.parse(raw || ""); } catch { s = null; }
  if (!s?.at) return { status: "warning", text: "Ainda não rodou. Toque em Atualizar Tudo." };
  const when = new Date(Date.parse(s.at) - 3 * 3600_000).toISOString(), at = `${brDate(when.slice(0, 10))} às ${when.slice(11, 16)}`;
  if (s.error) return { status: "error", text: `Falhou em ${at}: ${s.error}` };
  const text = `Última rodada em ${at}: ${s.contacts} ${s.contacts === 1 ? "contato registrado" : "contatos registrados"}, ${s.moved} ${s.moved === 1 ? "carrinho passado" : "carrinhos passados"} adiante${s.stuck ? `, ${s.stuck} à espera do gestor` : ""}${s.waiting ? `, ${s.waiting} com prazo vencido à espera de alguém da equipe para receber` : ""}.`;
  // Domingo não há rodada da manhã.
  return now - Date.parse(s.at) > 2.5 * 86_400_000 ? { status: "warning", text: `${text} Está parado desde então: toque em Atualizar Tudo.` } : { status: "ok", text };
}
