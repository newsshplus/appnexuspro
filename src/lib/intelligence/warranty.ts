/** Garantias e defeitos: prazo, texto pronto, cobrança de quem causou e o que cada produto custa em problema. */
export type Status = "aberto" | "analise" | "cliente" | "envio" | "resolvido" | "recusado";
export type Blame = "" | "fabrica" | "transportadora" | "loja" | "cliente";
export type Charge = "" | "cobrado" | "aceito" | "negado";
export interface Event { at: string; by: string | null; status?: Status; note?: string; resolution?: string; to?: string; charge?: Charge; due?: string }
export interface Case {
  id: string; code: number; created_at: string; created_by: string; assigned_to: string; status: Status; defect: string; detail: string; order_number: string; sku: string; product: string; qty: number;
  customer_name: string; customer_phone: string; customer_email: string; bought_on: string | null; received_on: string | null; opened_on: string; due_on: string; resolution: string; closed_on: string | null;
  cost: number; blame: Blame; charge_to: string; charge_status: Charge; recovered: number; photos: string[]; history: Event[];
}
export const STATUS: Record<Status, string> = { aberto: "Novo", analise: "Em análise", cliente: "Esperando o cliente", envio: "Troca ou conserto a caminho", resolvido: "Resolvido", recusado: "Recusado" };
export const DEFECTS: Record<string, [string, string, Blame]> = {
  defeito: ["Não funciona", "does not work", "fabrica"], parou: ["Parou de funcionar", "stopped working", "fabrica"], falta: ["Peça ou acessório faltando", "missing part or accessory", "fabrica"], quebrado: ["Chegou quebrado", "arrived broken", "transportadora"],
  errado: ["Produto errado", "wrong item", "loja"], diferente: ["Diferente do anúncio", "different from description", "loja"], arrependimento: ["Desistiu da compra", "customer changed mind", "cliente"], outro: ["Outro", "other", ""],
};
export const BLAME: Record<Exclude<Blame, "">, string> = { fabrica: "Fábrica", transportadora: "Transportadora", loja: "Nossa loja", cliente: "Cliente" };
export const SOLVED = ["Troca", "Conserto", "Devolução do dinheiro", "Desconto", "Envio de peça", "Orientação de uso"];
export const isOpen = (c: Pick<Case, "status">) => c.status !== "resolvido" && c.status !== "recusado";

const DAY = 86_400_000, num = (d: string) => Math.floor(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / DAY), iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export const br = (d: string) => d.slice(0, 10).split("-").reverse().join("/"), many = (n: number, a: string, b: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? a : b}`;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** 30 dias é o prazo do consumidor para o conserto (CDC, art. 18). */
export const dueFrom = (opened: string) => iso(num(opened) + 30);
export const daysLeft = (c: Pick<Case, "due_on">, today: string) => num(c.due_on) - num(today);
export const leftText = (n: number) => (n < 0 ? `passou do prazo há ${many(-n, "dia", "dias")}` : n === 0 ? "vence hoje" : `${n === 1 ? "falta" : "faltam"} ${many(n, "dia", "dias")}`);

/** Em que prazo do consumidor a reclamação cai. É referência: contrato, garantia do fabricante e venda a empresa mudam a conta. */
export function rightOf(received: string | null, bought: string | null, today: string): { ok: boolean | null; text: string } {
  const from = received || bought; if (!from) return { ok: null, text: "Informe a data de entrega para ver o prazo do cliente." };
  const n = num(today) - num(from), base = received ? "entrega" : "compra"; if (n < 0) return { ok: null, text: "A data está no futuro. Confira." };
  if (n <= 7) return { ok: true, text: `${many(n, "dia", "dias")} desde a ${base}: em compra pela internet, o consumidor ainda pode desistir e receber tudo de volta.` };
  if (n <= 90) return { ok: true, text: `${n} dias desde a ${base}: dentro dos 90 dias de garantia legal.` };
  return { ok: false, text: `${n} dias desde a ${base}: passou dos 90 dias da garantia legal. Veja a garantia do fabricante. Defeito escondido conta a partir de quando apareceu.` };
}

export const sortCases = (l: Case[]) => [...l].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (isOpen(a) ? a.due_on.localeCompare(b.due_on) : (b.closed_on || "").localeCompare(a.closed_on || "")) || b.code - a.code);
/** Mesmo pedido e produto com caso aberto: evita abrir duas vezes. */
export const sameOpen = (l: Case[], order: string, sku: string) => (order && sku ? l.find((c) => isOpen(c) && c.order_number.trim().toUpperCase() === order.trim().toUpperCase() && c.sku.trim().toUpperCase() === sku.trim().toUpperCase()) : undefined);

/** E-mail ao cliente conforme a situação. A pessoa revisa e envia. */
export function mailFor(c: Case, seller: string): { subject: string; body: string } {
  const first = c.customer_name.trim().split(/\s+/)[0] || "", what = c.product.split("\n")[0].slice(0, 90), ref = c.order_number ? ` do pedido ${c.order_number}` : "";
  const text: Record<Status, string> = {
    aberto: `Recebemos a sua reclamação sobre ${what}${ref} e já estamos cuidando dela. O número do seu atendimento é ${c.code}.\n\nPara adiantar, responda com fotos ou um vídeo curto do problema e da etiqueta do produto, se ainda não enviou.`,
    analise: `Estamos analisando o problema com ${what}${ref} (atendimento ${c.code}) e voltamos a falar com você assim que tivermos a resposta.`,
    cliente: `Para continuar o atendimento ${c.code}, sobre ${what}${ref}, precisamos de um retorno seu. Pode responder este e-mail com as informações pedidas?`,
    envio: `A solução do atendimento ${c.code}, sobre ${what}${ref}, já está a caminho${c.resolution ? `: ${c.resolution.toLowerCase()}` : ""}. Avise quando receber, por favor.`,
    resolvido: `O atendimento ${c.code}, sobre ${what}${ref}, foi concluído${c.resolution ? `: ${c.resolution.toLowerCase()}` : ""}. Ficou tudo certo?`,
    recusado: `Analisamos o atendimento ${c.code}, sobre ${what}${ref}, e não foi possível aprovar o pedido.\n\nMotivo: [explique aqui]\n\nSe você discorda ou tem mais informações, responda este e-mail.`,
  };
  return { subject: `Atendimento ${c.code}: ${what.slice(0, 60)}`, body: `Olá${first ? `, ${first}` : ""}!\n\n${text[c.status]}\n\n${seller || "Equipe de atendimento"}` };
}

export interface Bill { key: string; to: string; blame: "fabrica" | "transportadora"; cases: Case[]; cost: number }
/** O que ainda dá para cobrar, junto por fábrica ou transportadora. Caso recusado não é prova de defeito. */
export function toCharge(l: Case[]): Bill[] {
  const m = new Map<string, Bill>();
  for (const c of l) { if ((c.blame !== "fabrica" && c.blame !== "transportadora") || c.charge_status || c.status === "recusado") continue; const to = c.charge_to.trim(), key = `${c.blame}|${to.toUpperCase()}`, g = m.get(key) ?? { key, to, blame: c.blame, cases: [], cost: 0 }; g.cases.push(c); g.cost += Number(c.cost) || 0; m.set(key, g); }
  return [...m.values()].sort((a, b) => b.cost - a.cost || b.cases.length - a.cases.length);
}
/** Texto da cobrança, sem dados do cliente. Fábrica em inglês, transportadora em português. */
export function chargeText(b: Bill): string {
  const units = b.cases.reduce((a, c) => a + c.qty, 0);
  if (b.blame === "transportadora") return `Olá,\n\nRegistramos ${many(b.cases.length, "entrega", "entregas")} com avaria e pedimos a indenização:\n\n${b.cases.map((c) => `- Pedido ${c.order_number || "sem número"}: ${c.qty}x ${c.product.split("\n")[0]}. ${(c.detail || DEFECTS[c.defect]?.[0] || "").trim().replace(/[.\s]+$/, "")}.${c.received_on ? ` Entregue em ${br(c.received_on)}.` : ""}${c.cost > 0 ? ` Prejuízo: ${brl(Number(c.cost))}.` : ""}`).join("\n")}\n${b.cost > 0 ? `\nTotal: ${brl(b.cost)}\n` : ""}\nTemos fotos de ${many(b.cases.filter((c) => c.photos.length).length, "caso", "casos")}. Qual é o prazo para o pagamento?\n\nObrigado.`;
  const by = new Map<string, { name: string; sku: string; units: number; why: Map<string, number>; refs: number[] }>();
  for (const c of b.cases) { const k = c.sku || c.product, g = by.get(k) ?? { name: c.product.split("\n")[0], sku: c.sku, units: 0, why: new Map(), refs: [] }; g.units += c.qty; g.refs.push(c.code); const w = DEFECTS[c.defect]?.[1] || "other"; g.why.set(w, (g.why.get(w) || 0) + c.qty); by.set(k, g); }
  return `Hello,\n\nOur customers reported defects in ${units} ${units === 1 ? "unit" : "units"} supplied by you:\n\n${[...by.values()].map((g) => `- ${g.name}${g.sku ? ` (SKU ${g.sku})` : ""}: ${g.units} ${g.units === 1 ? "unit" : "units"}. ${[...g.why].map(([w, q]) => `${q} ${w}`).join(", ")}. Our case ${g.refs.length === 1 ? "number" : "numbers"}: ${g.refs.join(", ")}.`).join("\n")}\n\nWe have photos of ${b.cases.filter((c) => c.photos.length).length} of these ${b.cases.length} cases. Please tell us:\n1. The cause of the problem and how you will prevent it.\n2. If you will send replacements in our next order or give us a credit.\n\nThank you.`;
}

export interface Worst { sku: string; name: string; cases: number; units: number; cost: number; sold: number; rate: number | null; top: string }
export interface Report { total: number; open: number; late: number; cost: number; recovered: number; days: number | null; blame: { name: string; cases: number; cost: number }[]; worst: Worst[] }
/** Últimos 12 meses. A taxa só aparece com 20 vendas ou mais: com menos, um caso já parece um desastre. */
export function reportOf(l: Case[], sold: Map<string, number>, today: string): Report {
  const year = l.filter((c) => num(today) - num(c.opened_on) < 365), blame = new Map<string, { cases: number; cost: number }>(), prod = new Map<string, Worst & { why: Map<string, number> }>(), took = year.filter((c) => c.status === "resolvido" && c.closed_on).map((c) => num(c.closed_on!) - num(c.opened_on)).sort((a, b) => a - b);
  for (const c of year) {
    const b = c.blame ? BLAME[c.blame] : "Ainda sem definir", g = blame.get(b) ?? { cases: 0, cost: 0 }; g.cases++; g.cost += Number(c.cost) || 0; blame.set(b, g);
    if (c.status === "recusado" || c.defect === "arrependimento") continue;
    const k = c.sku.trim().toUpperCase().replace(/\s+/g, "") || c.product, p = prod.get(k) ?? { sku: c.sku, name: c.product.split("\n")[0], cases: 0, units: 0, cost: 0, sold: sold.get(k) || 0, rate: null, top: "", why: new Map() };
    p.cases++; p.units += c.qty; p.cost += Number(c.cost) || 0; const w = DEFECTS[c.defect]?.[0] || "Outro"; p.why.set(w, (p.why.get(w) || 0) + 1); prod.set(k, p);
  }
  return {
    total: year.length, open: l.filter(isOpen).length, late: l.filter((c) => isOpen(c) && daysLeft(c, today) < 0).length, cost: year.reduce((a, c) => a + (Number(c.cost) || 0), 0), recovered: year.reduce((a, c) => a + (Number(c.recovered) || 0), 0), days: took.length ? took[Math.floor(took.length / 2)] : null,
    blame: [...blame].map(([name, g]) => ({ name, ...g })).sort((a, b) => b.cost - a.cost || b.cases - a.cases),
    worst: [...prod.values()].map(({ why, ...p }) => ({ ...p, rate: p.sold >= 20 ? (p.units / p.sold) * 100 : null, top: [...why].sort((a, b) => b[1] - a[1])[0][0] })).sort((a, b) => b.cases - a.cases || b.cost - a.cost),
  };
}
/** "1.250,90" ou "1250.9" em número. */
export const moneyIn = (s: string): number | null => { const t = s.replace(/[^\d.,]/g, ""); if (!t) return 0; const v = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /\.\d{3}$/.test(t) ? t.replace(/\./g, "") : t); return Number.isFinite(v) && v >= 0 ? v : null; };
