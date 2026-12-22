import type { Portfolio } from "./portfolio";
import type { DemandForecast } from "./demand";
import type { Losing } from "./productMoves";
import type { Lead } from "../../../supabase/functions/_shared/recovery";
import type { CancelView } from "./cancellations";
import type { DiscountEffect } from "./discountEffect";
import type { MarginView } from "./margin";

export interface Decision { id: string; title: string; why: string; value: number; href: string }
export interface DecisionInput { portfolio?: Portfolio | null; leads?: Lead[]; forecast?: DemandForecast | null; stock?: Map<string, number | null>; price?: Map<string, number>; losing?: Losing[]; margin?: MarginView[]; cancel?: CancelView | null; discount?: DiscountEffect | null }
const n = (v: number) => Math.round(v).toLocaleString("pt-BR"), tab = (s: string) => `/vendas?tab=inteligencia&painel=${s}`;
const names = (l: { name: string }[]) => [...new Set(l.map((x) => x.name))].slice(0, 2).join(" e ");
/** As decisões que mais valem dinheiro nos próximos 90 dias. Todas usam o mesmo prazo para poderem ser comparadas. */
export function decisions(d: DecisionInput, max = 5): Decision[] {
  const out: Decision[] = [], add = (x: Decision) => { if (x.value >= 1) out.push(x); };
  if (d.portfolio) {
    const late = d.portfolio.top.filter((c) => c.late), fall = d.portfolio.falling;
    add({ id: "atrasados", title: `Ligar para ${n(late.length)} dos maiores clientes que estão atrasados`, why: "O valor é o que eles costumam comprar em 90 dias.", value: late.reduce((a, c) => a + c.year / 4, 0), href: "/vendas?tab=clientes-risco" });
    add({ id: "queda", title: `Entender por que ${n(fall.length)} clientes compram menos`, why: "O valor é o que deixaram de comprar, por 90 dias.", value: fall.reduce((a, f) => a + f.missing / 2, 0), href: "/vendas?tab=clientes-risco" });
  }
  if (d.leads?.length) { const best = [...d.leads].sort((a, b) => b.p * b.value - a.p * a.value).slice(0, 30); add({ id: "leads", title: `Falar com os ${n(best.length)} clientes com maior chance de comprar`, why: "O valor já considera a chance de cada um em 30 dias.", value: best.reduce((a, l) => a + l.p * l.value, 0), href: "/vendas?tab=meu-dia" }); }
  if (d.forecast && d.stock && d.price) {
    const short = d.forecast.products.map((p) => { const s = d.stock!.get(p.sku); return { name: p.name, lost: s == null ? 0 : Math.max(0, p.d90 - Math.max(0, s)) * (d.price!.get(p.sku) || 0) }; }).filter((p) => p.lost >= 50).sort((a, b) => b.lost - a.lost);
    if (short.length) add({ id: "repor", title: `Repor ${n(short.length)} produtos que vão faltar`, why: `Começando por ${names(short)}. O valor é a venda prevista em 90 dias que o estoque não cobre.`, value: short.reduce((a, p) => a + p.lost, 0), href: tab("demanda") });
  }
  if (d.losing?.length) add({ id: "queda-produto", title: `Revisar ${n(d.losing.length)} produtos que vendem menos que o normal`, why: `Começando por ${names(d.losing)}. Já desconta a época do ano.`, value: d.losing.reduce((a, l) => a + l.lost, 0), href: tab("queda") });
  if (d.margin) { const bad = d.margin.filter((m) => m.flag === "prejuizo"); if (bad.length) add({ id: "prejuizo", title: `Corrigir o preço de ${n(bad.length)} produtos vendidos abaixo do custo`, why: "O valor é o prejuízo dos últimos 90 dias.", value: bad.reduce((a, m) => a - m.lucro, 0), href: tab("margem") }); }
  if (d.cancel?.list.length) { const top = d.cancel.channel[0]; add({ id: "cancelamentos", title: `Atacar os cancelamentos${top ? ` em ${top.name}` : ""}`, why: "O valor é a perda real de 90 dias em todos os canais, sem os pedidos refeitos.", value: d.cancel.value - d.cancel.back, href: tab("cancelamentos") }); }
  if (d.discount) add({ id: "cupom", title: "Restringir cupom para quem já ia comprar", why: `${n(d.discount.anywayOrders)} pedidos em 90 dias foram de clientes que já estavam na hora normal de comprar.`, value: d.discount.anywayCost, href: tab("descontos") });
  return out.sort((a, b) => b.value - a.value).slice(0, max);
}
