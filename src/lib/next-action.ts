import { repurchaseHint } from "@/lib/repurchase";

export interface NextAction { title: string; why: string; message?: string }
interface Input {
  title: string; orders: { numero: string; data: string; valor: number }[]; convs: { status?: string | null; unread_count?: number | null; last_message_at?: string | null }[];
  calls: { id: string; started_at: string }[]; summaries: Record<string, any>; carts: any[]; waitlist: any[]; quotes: any[]; surveys: any[];
}
const DAY = 86400000;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** O que fazer agora com este cliente, do mais urgente para o menos. Problema aberto vem antes de qualquer venda. */
export function nextActions(d: Input, now = new Date()): NextAction[] {
  const t = now.getTime(), age = (s?: string | null) => (s && Number.isFinite(Date.parse(s)) ? (t - Date.parse(s)) / DAY : Infinity);
  const f = /^[\d+()\s-]*$|@/.test(d.title) ? "" : d.title.trim().split(/\s+/)[0], hi = `Olá${f ? `, ${f}` : ""}!`;
  const out: NextAction[] = [];
  const paid = d.orders.filter((o) => o.valor > 0).sort((a, b) => b.data.localeCompare(a.data)), lastBuy = paid[0]?.data.slice(0, 10) || "";
  const after = (s?: string | null) => String(s || "").slice(0, 10) > lastBuy; // aconteceu depois da última compra: ainda está em aberto

  const low = d.surveys.find((s) => s.rating != null && s.rating <= 3 && age(s.sent_at) <= 60);
  if (low) out.push({ title: "Resolver a reclamação antes de vender", why: `Deu nota ${low.rating} no pós-venda do pedido ${low.order_number}.`, message: `${hi} Vi que a sua experiência com o pedido ${low.order_number} não foi boa. Pode me contar o que aconteceu? Quero resolver para você.` });
  const call = [...d.calls].sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  if (call && age(call.started_at) <= 30 && d.summaries[call.id]?.analysis?.client_hostile) out.push({ title: "Cuidado no próximo contato", why: "Estava irritado na última chamada. Leia o resumo antes de falar com ele." });
  const wait = d.convs.find((c) => (c.unread_count || 0) > 0 && c.status === "open");
  if (wait) out.push({ title: "Responder no WhatsApp", why: "Há mensagem do cliente sem resposta." });
  const quote = d.quotes.filter((q) => ["sent", "awaiting_payment"].includes(q.status) && age(q.created_at) <= 30 && after(q.created_at)).sort((a, b) => Number(b.total_value) - Number(a.total_value))[0];
  if (quote) out.push({ title: "Cobrar a proposta em aberto", why: `Proposta de ${brl(Number(quote.total_value) || 0)} há ${Math.floor(age(quote.created_at))} dia(s), sem pagamento.`, message: `${hi} Conseguiu ver a proposta de ${brl(Number(quote.total_value) || 0)} que enviei? Posso ajudar com alguma dúvida?` });
  const cart = d.carts.find((c) => c.recovery_status !== "recovered" && age(c.cart_created_at) <= 15 && after(c.cart_created_at));
  if (cart) out.push({ title: "Recuperar o carrinho", why: `Deixou ${brl(Number(cart.total_value) || 0)} no carrinho há ${Math.floor(age(cart.cart_created_at))} dia(s).`, message: `${hi} Vi que você deixou itens no carrinho do nosso site. Ficou alguma dúvida? Posso ajudar a concluir.` });
  const want = d.waitlist.find((w) => w.status === "waiting");
  if (want) out.push({ title: "Oferecer alternativa ao produto em falta", why: `Está esperando ${want.product_name || want.sku}. Veja se já chegou ou se há um parecido.` });
  const hint = repurchaseHint(paid.map((o) => ({ order: o.numero, date: o.data, name: "", sku: "", qty: 1 })), now);
  if (hint?.due && hint.avgIntervalDays) out.push({ title: "Oferecer a recompra", why: `Compra a cada ${hint.avgIntervalDays} dias, em média, e a última foi há ${hint.daysSince}.`, message: `${hi} Está na hora de repor alguma coisa? Posso montar uma proposta com o que você costuma levar.` });
  else if (hint && hint.daysSince >= 120) out.push({ title: "Reativar o cliente", why: `Não compra há ${hint.daysSince} dias.`, message: `${hi} Faz um tempo que a gente não se fala. Está precisando de alguma coisa? Posso te mostrar as novidades.` });
  if (!paid.length && !quote && d.convs.length) out.push({ title: "Enviar a primeira proposta", why: "Já conversou com a empresa e ainda não comprou.", message: `${hi} Você ainda está procurando aquele produto? Posso preparar uma proposta sem compromisso.` });
  return out.slice(0, 3);
}
