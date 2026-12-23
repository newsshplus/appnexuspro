import { cleanPhone } from "@/lib/customer-segments";
import { REASONS, buyersOf, leadCode, outcomes, readContact, resting, type Contact, type How, type Lead, type Outcome, type Purchase, type Reason } from "../../../supabase/functions/_shared/recovery";
import type { Person } from "./passLead";
import type { Pitch } from "./pitches";

/* ---------- De qual análise veio o contato ---------- */
export const ANALYSES: Record<string, { label: string; tab: string; ask: string }> = {
  problema: { label: "Cliente que teve problema", tab: "problema", ask: "Ficou tudo resolvido com aquele pedido? O que faltou da nossa parte?" },
  reabrir: { label: "Orçamento para reabrir", tab: "reabrir", ask: "Ainda precisa do produto? Posso refazer com o valor de hoje?" },
  semana: { label: "Próximas 4 semanas", tab: "semanas", ask: "O que vai precisar no próximo pedido, e em que quantidade?" },
  trocar: { label: "Hora de trocar", tab: "trocar", ask: "O produto ainda está atendendo bem? Quantas horas por dia ele trabalha?" },
  epoca: { label: "Cliente da época", tab: "epoca", ask: "No ano passado você comprou nesta época. Vai precisar de novo?" },
  deixou: { label: "Deixou de levar", tab: "deixou", ask: "Mudou a necessidade ou passou a comprar de outro? Foi preço, prazo ou produto?" },
  quantidade: { label: "Compra em quantidade", tab: "quantidade", ask: "É para uso próprio, obra ou revenda? De quanto em quanto tempo usa essa quantidade?" },
  picadas: { label: "Compras picadas", tab: "picadas", ask: "O que você costuma usar por mês? Posso montar um pedido só?" },
  semdono: { label: "Carteira sem dono", tab: "sem-dono", ask: "Como foi a sua última compra? O que você mais usa no dia a dia?" },
  insistir: { label: "Quantas vezes insistir", tab: "insistir", ask: "O que falta para decidir: preço, prazo, frete ou aprovação de alguém?" },
  frete: { label: "Frete e fechamento", tab: "frete", ask: "O frete pesou na decisão? Posso cotar outra forma de envio?" },
  carrinho: { label: "Carrinho parado", tab: "carrinhos", ask: "Teve alguma dúvida ou dificuldade para concluir a compra?" },
  nao_pago: { label: "Pedido sem pagamento", tab: "naopagos", ask: "Conseguiu pagar? Precisa de um novo Pix ou boleto?" },
  orcamento: { label: "Orçamento parado", tab: "recuperacao", ask: "O que falta para fechar o orçamento?" },
  ritmo: { label: "Hora de recomprar", tab: "recuperacao", ask: "Como está o seu estoque? Já é hora de repor?" },
  segunda: { label: "Segunda compra", tab: "recuperacao", ask: "O produto atendeu? Tem mais alguma coisa que você usa?" },
  quente: { label: "Lead quente", tab: "leads", ask: "O que falta para fechar?" },
  voltam: { label: "Clientes que voltam", tab: "retencao", ask: "O produto atendeu? Precisa repor?" },
  parecido: { label: "Clientes parecidos", tab: "parecidos", ask: "O que mais você costuma comprar?" },
  funil: { label: "Parou no funil", tab: "funil", ask: "O que ficou faltando na nossa conversa?" },
  encalhado: { label: "Produto parado", tab: "parado", ask: "Ainda procura este produto?" },
};
/** Despacho é aviso sobre pedido já feito: não conta como contato de venda. */
export const analysisOf = (id: string): string => { const a = id.split("-")[0]; return a in ANALYSES ? a : ""; };

/* ---------- Registro do contato, sem nome, e-mail nem telefone ---------- */
export type Known = Person & { key?: string };
export interface Touch extends Contact { codes: string[]; analysis: string; /** Hora exata do contato. */ at?: number }
export const codesOf = (p: Known): string[] => [...new Set([p.key, p.email?.trim().toLowerCase(), cleanPhone(p.phone)].filter((x): x is string => !!x).map(leadCode))];
/** Mesmo registro da Recuperação: quem recebe contato aqui descansa lá também, inclusive no aviso diário. */
export function touchDetails(p: Known, analysis: string, how: How, reason?: Reason, until?: string, lead?: Lead): string {
  const k = codesOf(p);
  return JSON.stringify({ c: lead ? leadCode(lead.key) : k[0], k, a: analysis, s: lead?.source ?? "analise", h: how, ...(reason ? { r: reason } : {}), ...(until ? { u: until } : {}), p: lead ? Math.round(lead.p * 1000) / 1000 : 0, v: lead ? Math.round(lead.value) : 0 });
}
export function readTouch(row: { details?: string | null; created_at: string; user_id?: string }): Touch | null {
  const c = readContact(row); if (!c) return null; const d = JSON.parse(row.details!);
  return { ...c, codes: [...new Set([c.code, ...(Array.isArray(d.k) ? d.k.map(String) : [])])], analysis: String(d.a || d.s || ""), at: Date.parse(row.created_at) || undefined };
}
/** Códigos de quem ainda está no descanso, por qualquer análise. */
export const restingCodes = (l: Touch[], now = new Date()): Set<string> => new Set(l.filter((t) => resting([t], now).size).flatMap((t) => t.codes));
export function lastTouch(l: Touch[], p: Known): Touch | null { const k = new Set(codesOf(p)); let best: Touch | null = null; for (const t of l) if (t.codes.some((c) => k.has(c)) && (!best || t.day > best.day)) best = t; return best; }
export const HOW: Record<How, string> = { email: "e-mail aberto", ligacao: "ligação feita", whatsapp: "mensagem no WhatsApp", sem_interesse: "não vai comprar", repassado: "passado a outra pessoa", agendado: "retorno marcado" };

/* ---------- Lista única: todos os motivos de cada cliente juntos ---------- */
export interface Motive extends Pitch { analysis: string; value: number; seller: string; /** Quanto deve render em 30 dias, quando há histórico que sustente. */ expected?: number; key?: string; lead?: Lead }
export interface Unified { id: string; person: Known; seller: string; motives: Motive[]; expected: number | null; value: number }
const ORDER = Object.keys(ANALYSES), rank = (a: string) => ORDER.indexOf(a), first = (n: string) => n.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/)[0];
/** Junta por cliente. Contato igual só vale com o mesmo primeiro nome: telefone de loja ou de vendedor não pode unir empresas diferentes. */
export function unify(list: Motive[], touches: Touch[], worth: Map<string, number>, now = new Date()): Unified[] {
  const rest = restingCodes(touches, now), index = new Map<string, Unified>(), out: Unified[] = [];
  for (const m of [...list].sort((a, b) => rank(a.analysis) - rank(b.analysis) || b.value - a.value)) {
    const p = m.person, phone = cleanPhone(p.phone), email = (p.email || "").trim().toLowerCase(), key = m.key || (p as Known).key || "", n = first(p.name || ""); if (!phone && !email) continue;
    if (codesOf({ ...p, key }).some((c) => rest.has(c))) continue;
    const ids = [key && `k:${key}`, email && `e:${email}|${n}`, phone && `t:${phone}|${n}`].filter(Boolean) as string[], had = ids.map((i) => index.get(i)).find(Boolean);
    const u = had ?? { id: ids[0], person: { name: p.name, phone, email, key: key || undefined }, seller: "", motives: [], expected: null, value: 0 }; if (!had) out.push(u);
    u.person.phone ||= phone; u.person.email ||= email; u.person.name ||= p.name; u.person.key ||= key || undefined; u.seller ||= m.seller;
    if (!u.motives.some((x) => x.analysis === m.analysis)) u.motives.push(m);
    for (const i of ids) if (!index.has(i)) index.set(i, u);
  }
  for (const u of out) {
    // O mesmo orçamento parado e reaberto é um motivo só.
    const stale = u.motives.find((m) => m.analysis === "orcamento"); if (stale && u.motives.some((m) => m.analysis === "reabrir")) u.motives = u.motives.filter((m) => m !== stale);
    const parts = [u.person.key ? worth.get(u.person.key) : undefined, stale?.expected, ...u.motives.map((m) => m.expected)].filter((v): v is number => v !== undefined && v > 0);
    u.expected = parts.length ? Math.max(...parts) : null; u.value = Math.max(...u.motives.map((m) => m.value));
  }
  return out.sort((a, b) => (b.expected ?? 0) - (a.expected ?? 0) || b.motives.length - a.motives.length || b.value - a.value);
}

/* ---------- Qual análise vende ---------- */
export interface Result extends Outcome { id: string; rate: number | null }
export interface Results { analyses: Result[]; people: Result[]; reasons: { label: string; n: number }[]; total: Outcome }
export function resultsBy(touches: Touch[], rows: Purchase[], now = new Date()): Results {
  // O contato pode ter sido registrado por e-mail e a compra estar ligada ao telefone: os dois levam ao mesmo cliente.
  const alias = new Map<string, string | null>(); for (const b of buyersOf(rows).values()) for (const c of codesOf(b)) alias.set(c, alias.has(c) && alias.get(c) !== leadCode(b.key) ? null : leadCode(b.key));
  const list = touches.map((t) => ({ ...t, code: t.codes.map((c) => alias.get(c)).find(Boolean) || t.code }));
  const by = (f: (t: Touch) => string): Result[] => { const m = new Map<string, Touch[]>(); for (const t of list) { const k = f(t); if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(t); } return [...m].map(([id, l]) => { const o = outcomes(l, rows, now); return { id, ...o, rate: o.contacted >= 20 ? (o.bought / o.contacted) * 100 : null }; }).filter((r) => r.contacted).sort((a, b) => b.revenue - a.revenue || b.contacted - a.contacted); };
  const no = new Map<string, number>(); for (const t of list) if (t.how === "sem_interesse" && t.reason) no.set(REASONS[t.reason][0], (no.get(REASONS[t.reason][0]) || 0) + 1);
  return { analyses: by((t) => t.analysis), people: by((t) => t.userId || ""), reasons: [...no].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n), total: outcomes(list, rows, now) };
}
