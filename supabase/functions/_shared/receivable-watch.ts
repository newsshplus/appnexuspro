// Aviso da manhã de contas a receber: só quando algo mudou (venceu ontem, vence hoje ou promessa quebrada) e, na segunda, o resumo. Sem nome de cliente.
export interface OpenTitle { amount: number; paid_amount: number; due_on: string; promise_on: string | null; assigned_to: string | null }
const DAY = 86_400_000, many = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
export function receivableAlerts(l: OpenTitle[], managers: string[], now = Date.now()): { user_id: string; title: string; message: string }[] {
  const d = new Date(now - 3 * 3600_000), today = d.toISOString().slice(0, 10), monday = d.getUTCDay() === 1, since = new Date(d.getTime() - (monday ? 3 : 1) * DAY).toISOString().slice(0, 10);
  const fresh = (x?: string | null) => !!x && x >= since && x < today;
  const text = (t: OpenTitle[]) => { const late = t.filter((x) => x.due_on < today), due = t.filter((x) => x.due_on === today), broken = t.filter((x) => fresh(x.promise_on)); if (!due.length && !broken.length && !late.some((x) => fresh(x.due_on)) && !(monday && late.length)) return "";
    const sum = late.reduce((a, x) => a + Number(x.amount) - Number(x.paid_amount), 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
    return `${[late.length && `${many(late.length, "título vencido", "títulos vencidos")}, somando ${sum}`, due.length && many(due.length, "vence hoje", "vencem hoje"), broken.length && many(broken.length, "promessa de pagamento não cumprida", "promessas de pagamento não cumpridas")].filter(Boolean).join("; ")}. Veja em Vendas > Inteligência > Atendimento > Contas a receber.`; };
  const own = [...new Set(l.map((x) => x.assigned_to).filter((x): x is string => !!x && !managers.includes(x)))];
  return [...managers.map((m) => [m, l] as const), ...own.map((o) => [o, l.filter((x) => x.assigned_to === o)] as const)].flatMap(([user_id, t]) => { const message = text([...t]); return message ? [{ user_id, title: "Contas a receber", message }] : []; });
}
export async function loadOpenTitles(sb: any): Promise<OpenTitle[]> {
  const out: OpenTitle[] = [], end = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  for (let i = 0; i < 20; i++) { const { data, error } = await sb.from("receivables").select("amount,paid_amount,due_on,promise_on,assigned_to").eq("status", "aberto").lte("due_on", end).order("id").range(i * 1000, i * 1000 + 999); if (error) throw error; out.push(...(data || [])); if ((data || []).length < 1000) break; }
  return out;
}
