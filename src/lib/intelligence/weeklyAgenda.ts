import { businessDays, normalizeName } from "./forecast";
import type { Sale } from "./anomalies";
import type { Portfolio } from "./portfolio";
import type { Lead } from "../../../supabase/functions/_shared/recovery";

/** Pauta da conversa semanal. Metas vêm prontas da função oficial; aqui só são comparadas com o calendário. */
export interface GoalRow { vendedor: string; canal: string; meta_valor: number; faturado: number; pct_meta: number | null; tem_meta: boolean }
export interface OpenQuote { seller_name: string | null; customer_name: string | null; total_value: number | null; created_at: string }
export interface Topic { id: string; title: string; facts: string[]; ask: string }
export interface Agenda { seller: string; week: number; before: number; topics: Topic[] }
const DAY = 86_400_000, day = (s: string) => Math.floor(Date.parse(s.slice(0, 10)) / DAY), brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export const sellersOf = (sales: Sale[], since: string) => { const m = new Map<string, { name: string; v: number }>(); for (const s of sales) { const k = normalizeName(s.vendedora || ""); if (!k || s.status_class !== "faturada" || s.data_pedido < since) continue; const g = m.get(k) ?? { name: s.vendedora!.trim(), v: 0 }; g.v += Number(s.valor_sem_frete) || 0; m.set(k, g); } return [...m.values()].sort((a, b) => b.v - a.v).map((g) => g.name); };

export function weeklyAgenda(seller: string, d: { sales: Sale[]; goals: GoalRow[] | null; portfolio: Portfolio | null; leads: Lead[]; quotes: OpenQuote[] | null }, now = new Date()): Agenda {
  const me = normalizeName(seller), mine = (s: string | null | undefined) => normalizeName(s || "") === me, today = day(now.toLocaleDateString("sv-SE")), topics: Topic[] = [];
  const own = d.sales.filter((s) => mine(s.vendedora)), sum = (from: number, to: number, ok = true) => own.reduce((a, s) => { const x = day(s.data_pedido); return x >= from && x <= to && (s.status_class === "faturada") === ok ? a + (Number(s.valor_sem_frete) || 0) : a; }, 0);
  const week = sum(today - 7, today - 1), before = sum(today - 35, today - 8) / 4;
  topics.push({ id: "semana", title: "Como foi a semana", facts: [`Vendeu ${brl(week)} nos últimos 7 dias. A média das 4 semanas anteriores foi ${brl(before)}.`], ask: before > 0 && week < before * 0.8 ? "O que mudou nesta semana? Faltou contato, cliente ou produto?" : before > 0 && week > before * 1.2 ? "O que funcionou e dá para repetir na próxima semana?" : "Qual venda da semana deu mais trabalho e por quê?" });
  const goals = (d.goals || []).filter((g) => g.tem_meta && mine(g.vendedor));
  if (goals.length) {
    const biz = businessDays(now.getFullYear(), now.getMonth() + 1), left = biz.filter((x) => day(x) >= today).length, passed = (biz.length - left) / biz.length;
    const facts = goals.map((g) => { const got = Number(g.faturado) || 0, miss = Math.max(0, Number(g.meta_valor) - got); return `${g.canal}: ${brl(got)} de ${brl(Number(g.meta_valor))}${miss <= 0 ? ", meta batida" : left ? `; faltam ${brl(miss)}, ou ${brl(miss / left)} por dia útil` : `; faltaram ${brl(miss)}`}.` });
    const behind = goals.some((g) => Number(g.faturado) < Number(g.meta_valor) * passed * 0.9);
    topics.push({ id: "meta", title: "Meta do mês", facts: [...facts, `Já passaram ${Math.round(passed * 100)}% dos dias úteis.`], ask: behind ? "Quais clientes podem fechar nos próximos dias para recuperar o ritmo?" : "O que já está encaminhado para o resto do mês?" });
  }
  if (d.portfolio) {
    const late = d.portfolio.top.filter((c) => c.late && mine(c.seller)).slice(0, 5), fall = d.portfolio.falling.filter((f) => mine(f.client.seller)).slice(0, 5);
    if (late.length || fall.length) topics.push({ id: "clientes", title: "Clientes para não perder", facts: [...late.map((c) => `${c.name}: não compra há ${c.since} dias${c.rhythm ? `; o normal é a cada ${Math.round(c.rhythm)}` : ""}. Comprou ${brl(c.year)} em 12 meses.`), ...fall.map((f) => `${f.client.name}: comprou ${brl(f.now)} em 6 meses, contra ${brl(f.before)} nos 6 anteriores.`)], ask: "Qual foi o último contato com cada um e quem liga até sexta?" });
  }
  const quotes = (d.quotes || []).filter((q) => mine(q.seller_name) && Number(q.total_value) > 0).sort((a, b) => Number(b.total_value) - Number(a.total_value));
  if (quotes.length) topics.push({ id: "orcamentos", title: "Orçamentos em aberto", facts: [`${quotes.length} em aberto, somando ${brl(quotes.reduce((a, q) => a + Number(q.total_value), 0))}.`, ...quotes.slice(0, 5).map((q) => `${q.customer_name || "Cliente"}: ${brl(Number(q.total_value))}, há ${Math.max(0, today - day(q.created_at))} dias.`)], ask: "O que falta para cada um decidir: preço, prazo ou resposta nossa?" });
  const leads = d.leads.filter((l) => mine(l.seller)).sort((a, b) => b.p * b.value - a.p * a.value).slice(0, 5);
  if (leads.length) topics.push({ id: "oportunidades", title: "Quem tem mais chance de comprar agora", facts: leads.map((l) => `${l.name || "Cliente"}: ${l.product || l.what || "recompra"}, perto de ${brl(l.value)}.`), ask: "Quais destes já foram contatados? Vamos marcar dia para os outros." });
  const lost = sum(today - 30, today - 1, false), sold30 = sum(today - 30, today - 1);
  if (lost > 0 && lost >= (sold30 + lost) * 0.05) topics.push({ id: "perdas", title: "Cancelamentos e devoluções", facts: [`${brl(lost)} em 30 dias, ${Math.round((lost / (sold30 + lost)) * 100)}% do que passou pelo nome desta pessoa.`], ask: "Teve um motivo que se repetiu? O que dá para combinar antes de vender?" });
  return { seller, week, before, topics };
}
export const agendaText = (a: Agenda) => [`Pauta da semana: ${a.seller}`, ...a.topics.map((t, i) => `\n${i + 1}. ${t.title}\n${t.facts.map((f) => `- ${f}`).join("\n")}\nPergunta: ${t.ask}`), "\nCombinados:\n- "].join("\n");
