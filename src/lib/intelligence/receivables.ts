import { companyKey } from "./creditLimit";
import { br, many } from "./warranty";

/** Contas a receber: quem cobrar hoje, com que tom, e a leitura da planilha do banco ou do ERP. */
export interface Log { at: string; by: string | null; new?: boolean; status?: string; paid?: number; amount?: number; due?: string; promise?: string | null; to?: string | null; note?: string }
export interface Title {
  id: string; assigned_to: string | null; customer_name: string; customer_doc: string; customer_email: string; customer_phone: string; order_number: string; doc_number: string; parcel: string; amount: number; due_on: string;
  status: "aberto" | "pago" | "cancelado"; paid_amount: number; paid_on: string | null; promise_on: string | null; contacted_on: string | null; import_key: string | null; history: Log[];
}
const DAY = 86_400_000, num = (d: string) => Math.floor(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / DAY), iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10), cents = (v: number) => Math.round(v * 100) / 100;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const leftOf = (t: Pick<Title, "amount" | "paid_amount" | "status">) => (t.status === "aberto" ? Math.max(0, cents(Number(t.amount) - Number(t.paid_amount))) : 0);
export const lateDays = (t: Pick<Title, "due_on">, today: string) => num(today) - num(t.due_on);
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
export const debtorKey = (t: Pick<Title, "customer_doc" | "customer_name">) => (digits(t.customer_doc).length >= 11 ? digits(t.customer_doc) : companyKey(t.customer_name));

export type Stage = "vence" | "leve" | "firme" | "ligar" | "decidir";
export const STAGE: Record<Stage, [string, string]> = {
  vence: ["Vence em até 3 dias", "Lembre com gentileza. Evita atraso por esquecimento."], leve: ["Atraso de até 7 dias", "Costuma ser esquecimento. Um e-mail resolve a maioria."], firme: ["Atraso de 8 a 15 dias", "Peça uma data para o pagamento."],
  ligar: ["Atraso de 16 a 30 dias", "Ligue. E-mail sozinho já não resolve."], decidir: ["Mais de 30 dias", "Proponha um acordo e pare de vender a prazo para este cliente."],
};
export const stageOf = (late: number): Stage | null => (late > 30 ? "decidir" : late > 15 ? "ligar" : late > 7 ? "firme" : late > 0 ? "leve" : late >= -3 ? "vence" : null);

export interface Debtor { key: string; name: string; email: string; phone: string; assigned: string | null; titles: Title[]; late: number; open: number; worst: number; stage: Stage; broken: string | null; promise: string | null; contacted: string | null; /** Atraso de costume em dias, com 3 pagamentos ou mais. */ usual: number | null }
/** Um cartão por cliente: quem deve três títulos recebe uma cobrança só. Quem prometeu data futura ou foi cobrado há menos de 3 dias espera. */
export function debtors(all: Title[], today: string): { now: Debtor[]; wait: Debtor[] } {
  const m = new Map<string, Title[]>(); for (const t of all) { const k = debtorKey(t); if (k) m.set(k, [...(m.get(k) || []), t]); }
  const now: Debtor[] = [], wait: Debtor[] = [];
  for (const [key, l] of m) {
    const act = l.filter((t) => leftOf(t) > 0 && stageOf(lateDays(t, today))).sort((a, b) => a.due_on.localeCompare(b.due_on)); if (!act.length) continue;
    const paid = l.filter((t) => t.status === "pago" && t.paid_on).map((t) => num(t.paid_on!) - num(t.due_on)).sort((a, b) => a - b), pick = (f: (t: Title) => string) => act.map(f).find(Boolean) || l.map(f).find(Boolean) || "";
    const worst = lateDays(act[0], today), dates = act.map((t) => t.promise_on).filter((d): d is string => !!d).sort(), broken = dates.find((d) => d < today) || null, promise = dates.find((d) => d >= today) || null, contacted = act.map((t) => t.contacted_on || "").sort().pop() || null;
    const d: Debtor = { key, name: act[0].customer_name, email: pick((t) => t.customer_email), phone: pick((t) => t.customer_phone), assigned: act.map((t) => t.assigned_to).find(Boolean) || null, titles: act, late: cents(act.filter((t) => lateDays(t, today) > 0).reduce((a, t) => a + leftOf(t), 0)), open: cents(l.reduce((a, t) => a + leftOf(t), 0)), worst, stage: stageOf(worst)!, broken, promise, contacted, usual: paid.length >= 3 ? paid[Math.floor(paid.length / 2)] : null };
    // Título sem promessa não fica escondido atrás da promessa de outro.
    const held = act.every((t) => (t.promise_on && t.promise_on >= today) || (!(t.promise_on && t.promise_on < today && (t.contacted_on || "") <= t.promise_on) && t.contacted_on && num(today) - num(t.contacted_on) < 3)); (held ? wait : now).push(d);
  }
  const by = (a: Debtor, b: Debtor) => Number(!!b.broken) - Number(!!a.broken) || b.late - a.late || b.worst - a.worst;
  return { now: now.sort(by), wait: wait.sort(by) };
}

const nameOf = (t: Title) => [t.doc_number ? `título ${t.doc_number}` : t.order_number ? `pedido ${t.order_number}` : "título", t.parcel && `parcela ${t.parcel}`].filter(Boolean).join(", ");
export const titleLine = (t: Title) => `${nameOf(t)}, vencimento ${br(t.due_on)}, ${brl(leftOf(t))}${Number(t.paid_amount) > 0 ? " restantes" : ""}`;
export function dunning(d: Debtor, seller: string): { subject: string; body: string } {
  const list = d.titles.map((t) => `- ${titleLine(t)}`).join("\n"), one = d.titles.length === 1, total = one ? "" : `\n\nTotal: ${brl(d.titles.reduce((a, t) => a + leftOf(t), 0))}`;
  const [subject, open, end]: [string, string, string] = d.broken ? ["Sobre o pagamento combinado", `Tínhamos combinado o pagamento para ${br(d.broken)}, mas ainda não o localizamos:`, "Aconteceu alguma coisa? Consegue me dizer uma nova data?"] : ({
    vence: [one ? "Lembrete de vencimento" : "Lembrete de vencimentos", `Passando para lembrar ${one ? "deste vencimento" : "destes vencimentos"}:`, "Se precisar do boleto de novo, é só responder."],
    leve: ["Pagamento em aberto", `Ainda não localizamos ${one ? "este pagamento" : "estes pagamentos"}:`, "Pode ter sido esquecimento. Se precisar de um boleto atualizado, é só responder."],
    firme: ["Pagamento em atraso", `${one ? "Este pagamento continua" : "Estes pagamentos continuam"} em aberto:`, "Consegue me dizer em que data será feito?"],
    ligar: ["Precisamos falar sobre o pagamento em atraso", `${one ? "Este pagamento está" : "Estes pagamentos estão"} em atraso:`, "Se houver alguma dificuldade, me conte para acharmos uma solução. Qual é o melhor horário para conversarmos?"],
    decidir: ["Proposta para regularizar o pagamento", `${one ? "Este pagamento está" : "Há pagamentos"} em atraso há mais de 30 dias:`, "Queremos resolver isso com você. Podemos conversar sobre um acordo de pagamento?"],
  } as Record<Stage, [string, string, string]>)[d.stage];
  return { subject, body: `Olá!\n\n${open}\n\n${list}${total}\n\n${end}\n\nSe já pagou, desconsidere e, se puder, envie o comprovante.\n\n${seller || "Equipe financeira"}` };
}

export interface Totals { late: number; lateCount: number; week: number; month: number; got: number; ages: { label: string; value: number; count: number }[]; top: { name: string; value: number; share: number }[]; open: number }
export function totals(all: Title[], today: string): Totals {
  const ages = [["1 a 7 dias", 1, 7], ["8 a 15 dias", 8, 15], ["16 a 30 dias", 16, 30], ["31 a 90 dias", 31, 90], ["Mais de 90 dias", 91, 1e9]].map(([label, a, b]) => ({ label: label as string, a: a as number, b: b as number, value: 0, count: 0 })), who = new Map<string, { name: string; value: number }>(), r = { late: 0, lateCount: 0, week: 0, month: 0, got: 0, open: 0 };
  for (const t of all) {
    if (t.status !== "cancelado" && t.paid_on?.slice(0, 7) === today.slice(0, 7)) r.got += Number(t.paid_amount);
    const v = leftOf(t); if (!v) continue; const n = lateDays(t, today); r.open += v; const k = debtorKey(t), w = who.get(k) ?? { name: t.customer_name, value: 0 }; w.value += v; who.set(k, w);
    if (n > 0) { r.late += v; r.lateCount++; const g = ages.find((x) => n >= x.a && n <= x.b)!; g.value += v; g.count++; } else { if (n >= -7) r.week += v; if (n >= -30) r.month += v; }
  }
  return { ...r, ages: ages.map(({ label, value, count }) => ({ label, value, count })), top: [...who.values()].sort((a, b) => b.value - a.value).slice(0, 5).map((w) => ({ ...w, share: r.open ? (w.value / r.open) * 100 : 0 })) };
}
/** O que a empresa deve hoje e o que passou de 7 dias de atraso, para a ideia de crédito. */
export function debtOf(all: Title[], doc: string, names: string[], today: string): { owed: number; late: number } {
  const d = digits(doc), k = new Set(names.map(companyKey).filter(Boolean)), l = all.filter((t) => leftOf(t) > 0 && (digits(t.customer_doc) ? digits(t.customer_doc) === d : k.has(companyKey(t.customer_name))));
  return { owed: cents(l.reduce((a, t) => a + leftOf(t), 0)), late: cents(l.filter((t) => lateDays(t, today) > 7).reduce((a, t) => a + leftOf(t), 0)) };
}

/** Divide o valor em parcelas; os centavos que sobram ficam na última. */
export function parcels(total: number, count: number, first: string, every = 30): { amount: number; due_on: string; parcel: string }[] {
  const n = Math.max(1, Math.min(48, Math.floor(count))), each = Math.floor((total * 100) / n + 1e-6) / 100;
  return Array.from({ length: n }, (_, i) => ({ amount: i === n - 1 ? cents(total - each * (n - 1)) : each, due_on: iso(num(first) + every * i), parcel: n === 1 ? "" : `${i + 1}/${n}` }));
}

// ---------- Planilha do banco ou do ERP
export type Cell = string | number | boolean | Date | null | undefined;
const plain = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export type Col = "name" | "amount" | "due" | "doc" | "number" | "parcel" | "order" | "email" | "phone" | "paidOn" | "paid" | "status" | "balance";
// A ordem importa: "valor pago" e "data de pagamento" vêm antes de "valor" e "vencimento".
const HEAD: [Col, RegExp][] = [
  ["paidOn", /^(data|dt)( de| do| da)? (pagamento|pagto|pgto|recebimento|liquidacao|credito|baixa)|^(pago|recebido|liquidado) em|^pagamento$/], ["paid", /(valor|vlr|vl) (total )?(pago|recebido|liquidado)|^(pago|recebido)$/], ["balance", /^saldo( devedor| em aberto| a receber)?$|valor (em )?aberto/],
  ["due", /vencimento|^(dt|data) (de )?venc|^venc/], ["doc", /cnpj|cpf|^documento do (cliente|sacado|pagador)$/], ["email", /e ?mail/], ["phone", /telefone|celular|fone|whatsapp/], ["parcel", /parcela|^parc/], ["order", /pedido/],
  ["number", /nosso numero|numero (do )?(titulo|documento|boleto)|^n (titulo|doc|documento|boleto)|^(titulo|documento|duplicata|numero|boleto|nf|nota|nota fiscal|seu numero)$/], ["status", /situacao|status/], ["name", /cliente|sacado|pagador|razao social|^nome|devedor/], ["amount", /valor|^vlr|^vl /],
];
export function findHeader(rows: Cell[][]): { at: number; cols: Partial<Record<Col, number>> } | null {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cols: Partial<Record<Col, number>> = {}; (rows[i] || []).forEach((c, j) => { const h = plain(c); const k = h && h.length < 45 ? HEAD.find(([k, r]) => cols[k] === undefined && r.test(h))?.[0] : undefined; if (k) cols[k] = j; });
    if (cols.name !== undefined && cols.due !== undefined && (cols.amount !== undefined || cols.balance !== undefined)) return { at: i, cols };
  }
  return null;
}
export function dateIn(v: Cell): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : iso(Math.round(v.getTime() / DAY)); if (typeof v === "number") return v > 20000 && v < 80000 ? iso(Math.floor(v) - 25569) : null;
  const s = String(v ?? "").trim(), a = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s|$)/), b = s.match(/^(\d{4})-(\d{2})-(\d{2})/), p = a ? [a[3].length === 2 ? `20${a[3]}` : a[3], a[2].padStart(2, "0"), a[1].padStart(2, "0")] : b ? b.slice(1, 4) : null;
  if (!p) return null; const t = p.join("-"), d = Date.parse(`${t}T00:00:00Z`); return Number.isNaN(d) || new Date(d).toISOString().slice(0, 10) !== t ? null : t;
}
export function valueIn(v: Cell): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? cents(v) : null; const s = String(v ?? "").replace(/[^\d.,-]/g, ""); if (!/\d/.test(s)) return null;
  const c = s.lastIndexOf(","), p = s.lastIndexOf("."), n = Number(c > p ? s.replace(/\./g, "").replace(",", ".") : /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s.replace(/,/g, "")); return Number.isFinite(n) ? cents(n) : null;
}
export type NewTitle = Pick<Title, "customer_name" | "customer_doc" | "customer_email" | "customer_phone" | "order_number" | "doc_number" | "parcel" | "amount" | "due_on" | "status" | "paid_amount" | "paid_on"> & { import_key: string | null };
export interface Sheet { titles: NewTitle[]; bad: { line: number; why: string }[] }
export function readSheet(rows: Cell[][], today: string): Sheet | null {
  const h = findHeader(rows); if (!h) return null; const out: Sheet = { titles: [], bad: [] }, seen = new Map<string, number>();
  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i] || [], at = (k: Col): Cell => (h.cols[k] === undefined ? undefined : r[h.cols[k]!]), text = (k: Col) => String(at(k) ?? "").trim();
    if (!r.some((c) => String(c ?? "").trim())) continue; const name = text("name"), due = dateIn(at("due")); if (!name || (/^(sub)?total\b/i.test(name) && !due)) continue;
    const bal = valueIn(at("balance")), full = valueIn(at("amount")) ?? bal, st = plain(text("status")), when = dateIn(at("paidOn")), got = valueIn(at("paid")), open = /nao pag|a receb|aberto|vencid|pend|a vencer/.test(st);
    if (!due) { out.bad.push({ line: i + 1, why: "sem vencimento válido" }); continue; } if (!full || full <= 0) { out.bad.push({ line: i + 1, why: "sem valor válido" }); continue; }
    if (when && when > today) { out.bad.push({ line: i + 1, why: "pagamento com data no futuro" }); continue; }
    const cancelled = /cancel|estorn/.test(st), partial = got ?? (bal !== null && bal < full ? cents(full - bal) : 0), done = !cancelled && !open && (/\bpag[oa]\b|liquid|recebid|quitad/.test(st) || (!!when && !(partial > 0 && partial < full * 0.9)));
    const number = text("number"), parcel = text("parcel"), base = [digits(text("doc")) || companyKey(name), plain(number || text("order")), plain(parcel), due, number ? "" : full].join("|"), n = (seen.get(base) || 0) + 1; seen.set(base, n);
    out.titles.push({ customer_name: name.slice(0, 300), customer_doc: digits(text("doc")), customer_email: text("email").toLowerCase(), customer_phone: text("phone"), order_number: text("order"), doc_number: number, parcel, amount: full, due_on: due, status: cancelled ? "cancelado" : done ? "pago" : "aberto", paid_amount: cancelled ? 0 : done ? partial || full : Math.min(partial, full), paid_on: cancelled ? null : when || (done ? today : null), import_key: n > 1 ? `${base}#${n}` : base });
  }
  return out;
}
export interface Plan { add: NewTitle[]; change: { id: string; v: Partial<Title> }[]; same: number; kept: number; gone: Title[] }
/** Compara com o que já existe. Pagamento marcado no sistema nunca é desfeito por uma planilha antiga. */
export function planImport(have: Title[], s: Sheet): Plan {
  const by = new Map(have.filter((t) => t.import_key).map((t) => [t.import_key!, t])), keys = new Set(s.titles.map((t) => t.import_key)), p: Plan = { add: [], change: [], same: 0, kept: 0, gone: [] };
  for (const n of s.titles) {
    const o = by.get(n.import_key!); if (!o) { p.add.push(n); continue; } if (o.status !== "aberto" && n.status === "aberto") { p.kept++; continue; }
    const v: Partial<Title> = {}; if (n.status !== o.status) v.status = n.status; if (n.amount !== Number(o.amount)) v.amount = n.amount; if (n.paid_amount > Number(o.paid_amount)) { v.paid_amount = n.paid_amount; if (n.paid_on) v.paid_on = n.paid_on; }
    if (n.customer_email && !o.customer_email) v.customer_email = n.customer_email; if (n.customer_phone && !o.customer_phone) v.customer_phone = n.customer_phone;
    if (Object.keys(v).length) p.change.push({ id: o.id, v }); else p.same++;
  }
  p.gone = have.filter((t) => t.import_key && t.status === "aberto" && !keys.has(t.import_key)); return p;
}
/** Baixa total ou parcial. */
export function payment(t: Title, value: number, day: string): Partial<Title> { const paid = cents(Number(t.paid_amount) + value); return { paid_amount: paid, paid_on: day, status: paid >= Number(t.amount) - 0.009 ? "pago" : "aberto", promise_on: null }; }
