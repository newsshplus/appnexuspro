// Aviso da manhã sobre garantias perto do prazo ou vencidas. O texto não leva nome de cliente.
export interface OpenCase { code: number; due_on: string; assigned_to: string }
export const WARRANTY_TITLE = "Garantias perto do prazo", CLOSED = "(resolvido,recusado)";
const days = (a: string, b: string) => Math.round((Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
const many = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
export function warrantyAlerts(cases: OpenCase[], managers: string[], now = Date.now()): { user_id: string; title: string; message: string }[] {
  const today = new Date(now - 3 * 3600_000).toISOString().slice(0, 10), near = cases.filter((c) => days(c.due_on, today) <= 5), by = new Map<string, OpenCase[]>();
  for (const c of near) by.set(c.assigned_to, [...(by.get(c.assigned_to) || []), c]);
  for (const m of managers) if (near.length) by.set(m, near);
  return [...by].map(([user_id, l]) => { const late = l.filter((c) => days(c.due_on, today) < 0), soon = l.length - late.length, first = [...l].sort((a, b) => a.due_on.localeCompare(b.due_on)).slice(0, 5).map((c) => `nº ${c.code}`).join(", ");
    return { user_id, title: WARRANTY_TITLE, message: `${[late.length ? many(late.length, "caso passou do prazo", "casos passaram do prazo") : "", soon ? many(soon, "caso vence em até 5 dias", "casos vencem em até 5 dias") : ""].filter(Boolean).join(" e ")}: ${first}${l.length > 5 ? " e outros" : ""}. Veja em Vendas > Inteligência > Atendimento > Garantias e defeitos.` }; });
}
export async function loadOpenCases(sb: any): Promise<OpenCase[]> { const { data, error } = await sb.from("warranty_cases").select("code,due_on,assigned_to").not("status", "in", CLOSED).order("due_on").limit(1000); if (error) throw error; return data || []; }
