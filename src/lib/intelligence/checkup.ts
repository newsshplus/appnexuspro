import { cleanPhone } from "@/lib/customer-segments";
import { stageOf } from "../../../supabase/functions/_shared/order-status";
import type { Purchase } from "../../../supabase/functions/_shared/recovery";
import type { CancelSale } from "./cancellations";
import { bulkBuyers, nextWeeks, replaceTime, troubled, type Item } from "./lot10";
import { deals, freightEffect, freightPct, reopen, seasonal, specialties, type Quote, type Stocked } from "./lot8";
import { dispatch, dropped, ownerless, showDay, splitOrders, type CrmOwner, type FreightRow, type SentOrder } from "./lot9";

/** Confere se há dado suficiente e coerente por trás das análises. Só contagens: nenhum nome, contato ou número de pedido sai daqui. */
export interface CheckInput {
  quotes?: Quote[]; sales?: { rows: (Purchase & { freight?: number; order?: string })[]; truncated: boolean }; items?: Item[]; team?: [string, string][]; crm?: CrmOwner[]; catalog?: Stocked;
  dispatch?: { orders: SentOrder[]; freight: FreightRow[]; newest: string }; cancels?: CancelSale[];
}
export interface CheckLine { label: string; value: string; warn?: string }
export interface CheckGroup { title: string; lines: CheckLine[] }
const n0 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }), money = (v: number) => `R$ ${n0(v)}`, tally = (l: string[]) => { const m = new Map<string, number>(); l.forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };
const part = (label: string, l: unknown[], ok: number, min: number, why: string): CheckLine => { const p = l.length ? (ok / l.length) * 100 : 0; return { label, value: `${n0(ok)} de ${n0(l.length)} (${n0(p)}%)`, warn: l.length && p < min ? why : undefined }; };
export function checkup(x: CheckInput, now = new Date()): CheckGroup[] {
  const out: CheckGroup[] = [], missing = (title: string) => out.push({ title, lines: [{ label: "Leitura", value: "falhou", warn: "Os dados não puderam ser lidos. Tente de novo; se repetir, me mande esta tela." }] }), at = now.getTime();
  if (!x.quotes) missing("Orçamentos do PDV"); else {
    const q = x.quotes, d = deals(q, at), done = d.filter((y) => y.closed), names = new Map(x.team || []), f = freightEffect(d, at), s = specialties(d, names);
    out.push({ title: "Orçamentos do PDV (12 meses)", lines: [
      { label: "Orçamentos", value: n0(q.length), warn: q.length < 30 ? "Poucos orçamentos: Frete e fechamento, Quem vende melhor o quê e Quantos orçamentos fazer ainda não têm base." : undefined },
      { label: "Situações", value: tally(q.map((y) => y.status)).map(([k, v]) => `${k} ${n0(v)}`).join(", ") || "nenhuma" },
      { label: "Negociações", value: `${n0(d.length)}, ${n0(done.length)} encerradas, ${n0(d.filter((y) => y.paid).length)} pagas`, warn: q.length >= 30 && !d.some((y) => y.paid) ? "Nenhuma aparece como paga: a baixa do pagamento pode não estar chegando ao PDV, e a conversão sairia zero." : undefined },
      part("Com frete lançado", q, q.filter((y) => freightPct(y) !== null).length, 40, "Sem o frete no orçamento, Frete e fechamento usa só parte dos casos."),
      part("Com telefone ou e-mail", q, q.filter((y) => cleanPhone(y.customer_phone) || y.customer_email).length, 70, "Sem contato, orçamentos refeitos contam como clientes diferentes."),
      part("Com preço por item", q, q.filter((y) => y.items?.length && y.items.every((i) => Number(i.unit_price) > 0)).length, 70, "Sem o preço por item, Orçamentos para reabrir não consegue comparar."),
      part("Ligados a uma conversa", q, q.filter((y) => y.whatsapp_conversation_id).length, 30, "Quantas vezes insistir só usa orçamentos feitos de dentro da conversa."),
      { label: "Com motivo de perda", value: n0(q.filter((y) => y.lost_reason).length) },
      { label: "Frete e fechamento", value: f ? (f.limit === null ? "sem diferença clara" : `cai a partir de ${f.limit}%`) : "faltam casos" },
      { label: "Quem vende melhor o quê", value: `${s.length} tipos, ${s.filter((y) => y.best).length} com destaque` },
      { label: "Orçamentos para reabrir", value: x.catalog && x.sales ? n0(reopen(d, x.catalog, x.sales.rows, at).length) : "sem catálogo ou vendas" } ] });
  }
  if (!x.sales) missing("Vendas"); else {
    const r = x.sales.rows, keys = new Set(r.map((y) => y.key)), se = seasonal(r, now), sp = splitOrders(r, now), nw = nextWeeks(r, now), first = r.reduce((a, y) => (y.date < a ? y.date : a), "9999-12-31");
    out.push({ title: "Vendas faturadas (24 meses)", lines: [
      { label: "Linhas e clientes", value: `${n0(r.length)} linhas, ${n0(keys.size)} clientes`, warn: x.sales.truncated ? "O histórico passou do limite de leitura e a parte mais antiga ficou de fora." : undefined },
      { label: "Desde", value: r.length ? first.split("-").reverse().join("/") : "sem vendas" },
      part("Com vendedor", r, r.filter((y) => y.seller).length, 70, "Vendas sem vendedor aumentam a Carteira sem dono."),
      part("Com telefone ou e-mail", r, r.filter((y) => cleanPhone(y.phone) || y.email).length, 50, "Sem contato, o cliente é reconhecido só pelo nome e não dá para ligar nem escrever."),
      part("Com frete", r, r.filter((y) => Number(y.freight) > 0).length, 20, "Pouca venda com frete: Compras picadas mostra menos do que existe."),
      { label: "Clientes da época", value: `${n0(se.list.length)}${se.rate === null ? "" : `; repetem ${n0(se.rate)}%, os demais ${se.base === null ? "-" : `${n0(se.base)}%`}`}` },
      { label: "Compras picadas", value: `${n0(sp.length)}, até ${money(sp.reduce((a, y) => a + y.saved, 0))} de frete` },
      { label: "Próximas 4 semanas", value: `${n0(nw.list.length)}${nw.hit === null ? "" : `; acerto de ${n0(nw.hit)}% em ${n0(nw.sample)}`}` } ] });
    if (!x.team || !x.crm) missing("Carteira sem dono"); else { const g = ownerless(r, x.team, x.crm, now), by = (w: string) => g.filter((y) => y.why === w), c = (w: string) => `${by(w).length} nomes, ${n0(by(w).reduce((a, y) => a + y.clients.length, 0))} clientes, ${money(by(w).reduce((a, y) => a + y.year, 0))}`, link = by("vinculo").reduce((a, y) => a + y.clients.length, 0), all = g.reduce((a, y) => a + y.clients.length, 0);
      out.push({ title: "Carteira sem dono", lines: [{ label: "Usuários ligados a vendedor", value: n0(x.team.length) }, { label: "Contatos do CRM com responsável", value: n0(x.crm.length) }, { label: "Pararam de vender", value: c("parou") }, { label: "Vendem sem usuário ligado", value: c("vinculo"), warn: link > all / 2 && link > 10 ? "A maior parte é falta de ligação entre o nome da planilha e o usuário. Ligue no Admin antes de repassar clientes." : undefined }, { label: "Venda sem vendedor", value: c("sem") }] }); }
  }
  if (!x.items) missing("Vendas por produto"); else {
    const c = x.sales?.rows || [], rt = replaceTime(x.items, c, false, now), dr = dropped(x.items, c, false, now), bk = bulkBuyers(x.items, c, false, now);
    out.push({ title: "Vendas por produto (24 meses)", lines: [{ label: "Linhas", value: n0(x.items.length), warn: x.items.length < 200 ? "Poucos itens: use Importar histórico na Curva ABC." : undefined }, part("Com contato", x.items, x.items.filter((i) => i.customer_email || cleanPhone(i.customer_phone)).length, 50, "Sem contato, as listas por produto ficam menores."), { label: "Deixou de levar", value: `${n0(dr.length)}, ${money(dr.reduce((a, y) => a + y.yearly, 0))} por ano` }, { label: "Hora de trocar", value: `${n0(rt.rules.length)} tipos com prazo, ${n0(rt.list.length)} clientes` }, { label: "Compra em quantidade", value: n0(bk.length) }] });
  }
  if (!x.dispatch) missing("Despacho"); else {
    const { orders, freight, newest } = x.dispatch, r = dispatch(orders, freight, now), recent = orders.filter((o) => at - Date.parse(o.order_date) < 30 * 86400_000), odd = tally(orders.filter((o) => !stageOf({ status: o.status || "" })).map((o) => o.status || "vazio")), old = !newest || at - Date.parse(newest) > 5 * 86400_000;
    out.push({ title: "Despacho (180 dias)", lines: [
      { label: "Pedidos do Magento", value: n0(orders.length) }, { label: "Situações", value: tally(orders.map((o) => o.status || "vazio")).slice(0, 10).map(([k, v]) => `${k} ${n0(v)}`).join(", ") || "nenhuma", warn: odd.length ? `Situação que o sistema não reconhece: ${odd.slice(0, 4).map(([k]) => k).join(", ")}.` : undefined },
      { label: "Fretes com número do Magento", value: n0(freight.length) }, { label: "Último frete", value: newest ? newest.split("-").reverse().join("/") : "nenhum", warn: old ? "Fretes desatualizados: pedidos já enviados vão aparecer como parados." : undefined },
      part("Pedidos com frete ligado", orders, r.measured, 40, "Poucos pedidos encontram o frete: o número do pedido na planilha de Transportadoras pode não ser o do Magento."),
      { label: "Prazo", value: r.usual === null ? "sem base" : `${n0(r.usual)} dias úteis no meio, ${n0(r.slow)} para 8 em cada 10` },
      { label: "Parados", value: `${n0(r.waiting.length)}, ${money(r.value)}`, warn: recent.length >= 10 && r.waiting.length > recent.length * 0.3 ? "Alto demais para o volume da loja. É mais provável que falte lançar frete ou mudar a situação no Magento do que estar tudo parado." : undefined } ] });
  }
  if (!x.cancels) missing("Cancelamentos"); else { const t = troubled(x.cancels, x.sales?.rows || [], now); out.push({ title: "Cancelamentos (12 meses)", lines: [{ label: "Situações", value: tally(x.cancels.map((c) => c.status_class)).map(([k, v]) => `${k} ${n0(v)}`).join(", ") || "nenhuma" }, { label: "Cliente que teve problema", value: `${n0(t.list.length)}, ${n0(t.list.filter((y) => y.person.phone || y.person.email).length)} com contato${t.back === null ? "" : `; voltam ${n0(t.back)}%`}` }] }); }
  return out;
}
export const checkText = (g: CheckGroup[], now = new Date()) => `Conferência das análises, ${showDay(Math.floor((now.getTime() - 3 * 3600_000) / 86400_000))}\n\n${g.map((x) => `${x.title}\n${x.lines.map((l) => `- ${l.label}: ${l.value}${l.warn ? ` [ATENÇÃO: ${l.warn}]` : ""}`).join("\n")}`).join("\n\n")}`;
