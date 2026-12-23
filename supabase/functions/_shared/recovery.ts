// Recuperação de vendas: a chance de cada cliente comprar sai do histórico da própria loja, nunca de peso escolhido à mão.
// Regras puras, usadas pela tela e pelo aviso diário. Só lê pedidos já faturados; não altera cálculo de vendas nem de metas.
import { cleanPhone } from "./customer-keys.ts";

const DAY = 86_400_000;
export const HORIZON = 30;
const STEP = 30, MAX_CUTS = 12, MIN_HISTORY = 180, SHRINK = 20, MAX_SINCE = 540;
export const dayOf = (iso: string): number => Math.floor(Date.parse(String(iso).slice(0, 10)) / DAY);

export interface Purchase { key: string; name: string; phone: string; email: string; date: string; value: number; seller?: string; product?: string; sku?: string }
export interface Buyer { key: string; name: string; phone: string; email: string; seller: string; product: string; sku: string; days: number[]; values: number[] }

/** Um dia de compra por cliente (vários pedidos ou linhas no mesmo dia contam uma vez), do mais antigo ao mais novo. */
export function buyersOf(rows: Purchase[]): Map<string, Buyer> {
  const out = new Map<string, Buyer>(), byDay = new Map<string, Map<number, number>>();
  for (const r of [...rows].sort((a, b) => b.date.localeCompare(a.date))) {
    const d = dayOf(r.date);
    if (!r.key || !Number.isFinite(d)) continue;
    const b = out.get(r.key) ?? { key: r.key, name: "", phone: "", email: "", seller: "", product: "", sku: "", days: [], values: [] };
    b.name ||= r.name; b.phone ||= cleanPhone(r.phone); b.email ||= r.email; b.seller ||= r.seller || ""; b.product ||= r.product || ""; b.sku ||= r.sku || "";
    out.set(r.key, b);
    const m = byDay.get(r.key) ?? new Map<number, number>();
    m.set(d, (m.get(d) || 0) + r.value); byDay.set(r.key, m);
  }
  for (const [k, b] of out) for (const [d, v] of [...byDay.get(k)!].sort((x, y) => x[0] - y[0])) { b.days.push(d); b.values.push(v); }
  return out;
}

const cutIn = (v: number, edges: number[]) => edges.filter((e) => v >= e).length;
const recent = (b: Buyer, n: number) => { const v = b.values.slice(Math.max(0, n - 5), n); return v.reduce((a, x) => a + x, 0) / v.length; };
export interface Moment { group: string; cell: string; since: number; rhythm: number | null; ratio: number | null; ticket: number }
/** Situação do cliente na data `at`, só com o que já se sabia até ali. null = ainda não tinha comprado ou sumiu há tempo demais. */
export function momentOf(b: Buyer, at: number): Moment | null {
  let n = b.days.length; while (n && b.days[n - 1] > at) n--;
  if (!n) return null;
  const since = at - b.days[n - 1], ticket = recent(b, n);
  if (since > MAX_SINCE || !(ticket > 0)) return null;
  if (n === 1) return { group: "1", cell: `1|${cutIn(since, [30, 60, 120, 240])}`, since, rhythm: null, ratio: null, ticket };
  const rhythm = Math.max(3, (b.days[n - 1] - b.days[0]) / (n - 1)), ratio = since / rhythm, group = n === 2 ? "2" : n < 5 ? "3" : "5";
  return { group, cell: `${group}|${cutIn(ratio, [0.5, 1, 1.5, 2.5, 5])}`, since, rhythm, ratio, ticket };
}

interface Tally { n: number; hits: number }
export interface Model { cells: Map<string, Tally>; groups: Map<string, Tally>; all: Tally; factor: number }
const add = (m: Map<string, Tally>, k: string, hit: boolean) => { const t = m.get(k) ?? { n: 0, hits: 0 }; t.n++; if (hit) t.hits++; m.set(k, t); };
function after(b: Buyer, at: number, h = HORIZON): number { let v = 0; for (let i = b.days.length - 1; i >= 0 && b.days[i] > at; i--) if (b.days[i] <= at + h) v += b.values[i]; return v; }

export function chance(m: Model, x: Moment): number {
  const base = m.all.n ? m.all.hits / m.all.n : 0, g = m.groups.get(x.group), group = g ? (g.hits + SHRINK * base) / (g.n + SHRINK) : base, c = m.cells.get(x.cell);
  // Situação com poucos casos no passado puxa para a média do grupo: não promete com base em 2 ou 3 clientes.
  return c ? (c.hits + SHRINK * group) / (c.n + SHRINK) : group;
}
/** Repete a foto da carteira em datas passadas e conta quem comprou nos dias seguintes (30, 60 ou 90). */
export function learn(buyers: Iterable<Buyer>, cuts: number[], h = HORIZON): Model {
  const m: Model = { cells: new Map(), groups: new Map(), all: { n: 0, hits: 0 }, factor: 1 }, seen: [Moment, number][] = [];
  for (const b of buyers) for (const at of cuts) {
    const x = momentOf(b, at); if (!x) continue;
    const got = after(b, at, h), hit = got > 0;
    add(m.cells, x.cell, hit); add(m.groups, x.group, hit); m.all.n++; if (hit) m.all.hits++;
    seen.push([x, got]);
  }
  let expected = 0, real = 0;
  for (const [x, got] of seen) { expected += chance(m, x) * x.ticket; real += got; }
  // Quem volta às vezes compra mais de uma vez ou mais que o normal: corrige pelo que aconteceu de verdade.
  if (expected > 0 && real > 0) m.factor = Math.min(2 * h / HORIZON, Math.max(0.5, real / expected));
  return m;
}
/** Só contagens da loja, sem nenhum dado de cliente: pode ir para a tela do vendedor. */
export interface PackedModel { cells: [string, number, number][]; groups: [string, number, number][]; n: number; hits: number; factor: number }
export const packModel = (m: Model): PackedModel => { const p = (x: Map<string, Tally>) => [...x].map(([k, t]): [string, number, number] => [k, t.n, t.hits]); return { cells: p(m.cells), groups: p(m.groups), n: m.all.n, hits: m.all.hits, factor: m.factor }; };
export const unpackModel = (p: PackedModel): Model => { const u = (x: [string, number, number][]) => new Map(x.map(([k, n, hits]) => [k, { n, hits }])); return { cells: u(p.cells), groups: u(p.groups), all: { n: p.n, hits: p.hits }, factor: p.factor }; };
export const enoughHistory = (m: Model): boolean => m.all.n >= 100 && m.all.hits >= 20;
export const cutsUntil = (last: number, first: number): number[] => Array.from({ length: MAX_CUTS }, (_, i) => last - i * STEP).filter((d) => d - first >= MIN_HISTORY);

export interface Backtest { months: number; expected: number; real: number; errorPct: number; buyers: number; topShare: number }
/** Prova honesta: em cada um dos últimos meses fechados, prevê só com o passado e compara com o que aconteceu. */
export function backtest(buyers: Buyer[], today: number, first: number, h = HORIZON, mine?: (seller: string) => boolean): Backtest | null {
  let expected = 0, real = 0, hits = 0, top = 0, months = 0, error = 0;
  for (let k = 1; k <= 3; k++) {
    const at = today - h - (k - 1) * HORIZON, cuts = cutsUntil(at - h, first);
    if (cuts.length < 2) break;
    const m = learn(buyers, cuts, h);
    const list = buyers.flatMap((b) => { if (mine && !mine(b.seller)) return []; const x = momentOf(b, at); return x ? [{ p: chance(m, x), e: chance(m, x) * x.ticket * m.factor, got: after(b, at, h) }] : []; });
    if (list.length < 30) break;
    const e = list.reduce((a, x) => a + x.e, 0), r = list.reduce((a, x) => a + x.got, 0);
    if (r <= 0) break;
    list.sort((a, b) => b.p - a.p);
    months++; expected += e; real += r; error += Math.abs(e - r) / r;
    hits += list.filter((x) => x.got > 0).length; top += list.slice(0, Math.ceil(list.length / 5)).filter((x) => x.got > 0).length;
  }
  return months ? { months, expected: expected / months, real: real / months, errorPct: (error / months) * 100, buyers: hits / months, topShare: hits ? (top / hits) * 100 : 0 } : null;
}

export type Source = "carrinho" | "nao_pago" | "orcamento" | "ritmo" | "segunda";
/** Produto do carrinho com o preço daquele dia, para comparar com o de hoje. */
export interface CartItem { sku: string; name: string; price: number }
export interface OpenDeal { source: "carrinho" | "nao_pago" | "orcamento"; email: string; phone: string; name: string; date: string; value: number; seller?: string; sellerId?: string | null; what?: string; skus?: string[]; items?: CartItem[]; state?: "paid" | "closed" }
export interface Lead {
  key: string; source: Source; name: string; phone: string; email: string; seller: string; sellerId?: string | null; product: string; what: string; skus: string[]; /** Só em carrinho. */ items?: CartItem[]; at?: string;
  value: number; p: number; expected: number; since: number; rhythm: number | null; orders: number; base: number;
  /** Está entre os clientes que, juntos, fazem metade das vendas dos últimos 12 meses. */
  vip?: boolean;
  /** Vendedor ausente de quem este cliente é, quando a lista é de quem está cobrindo. */
  cover?: string;
}
/** Cliente de marketplace não é nosso para abordar: o contato é da plataforma. */
export const MARKETPLACE = /@[^@]*(mercadoli[bv]re|marketplace\.amazon|amazon\.com|shopee|magazineluiza|magalu|americanas|b2w|tiktok|casasbahia|viavarejo|madeiramadeira)/i;
/** Os maiores compradores dos últimos 12 meses que, somados, fazem metade das vendas a clientes identificados. */
export function topCustomers(buyers: Iterable<Buyer>, today: number, share = 0.5): Set<string> {
  const list: [string, number][] = []; let total = 0;
  for (const b of buyers) {
    if (MARKETPLACE.test(b.email)) continue;
    let v = 0; b.days.forEach((d, i) => { if (today - d < 365 && d <= today) v += b.values[i]; });
    if (v > 0) { list.push([b.key, v]); total += v; }
  }
  const out = new Set<string>(); let sum = 0;
  for (const [k, v] of list.sort((a, b) => b[1] - a[1])) { if (sum >= total * share) break; out.add(k); sum += v; }
  return out;
}
const AGE = [0, 1, 3, 7, 14, 30];
const ageCell = (d: number) => cutIn(d, AGE) - 1;

/** Dos que estavam abertos com a mesma idade no passado, quantos compraram nos 30 dias seguintes. */
export function dealRates(deals: { key: string; day: number }[], buyers: Map<string, Buyer>, today: number): Tally[] {
  const out = AGE.slice(0, 5).map(() => ({ n: 0, hits: 0 }));
  for (const d of deals) {
    const next = buyers.get(d.key)?.days.find((x) => x >= d.day);
    for (let i = 0; i < 5; i++) {
      const at = d.day + AGE[i];
      if (at + HORIZON > today || (next !== undefined && next < at)) break;
      out[i].n++; if (next !== undefined && next <= at + HORIZON) out[i].hits++;
    }
  }
  return out;
}

export interface Recovery { leads: Lead[]; future: { expected: number; buyers: number; people: number }; test: Backtest | null; enough: boolean; model: PackedModel }
/** Junta tudo: quem abordar hoje, com a chance real, e quanto a carteira atual deve comprar nos próximos 30 dias. */
export function buildRecovery(rows: Purchase[], deals: OpenDeal[], now = new Date(), o: { test?: boolean; mine?: (seller: string) => boolean } = {}): Recovery {
  const today = dayOf(now.toISOString()), map = buyersOf(rows), buyers = [...map.values()];
  const first = buyers.reduce((a, b) => Math.min(a, b.days[0]), Infinity), cuts = cutsUntil(today - HORIZON, first);
  const m = learn(buyers, cuts), enough = enoughHistory(m), vip = topCustomers(buyers, today);
  const alias = new Map<string, string>();
  for (const r of rows) { if (r.email) alias.set(r.email, r.key); const p = cleanPhone(r.phone); if (p && !alias.has(p)) alias.set(p, r.key); }
  const keyFor = (d: OpenDeal) => { const e = d.email.trim().toLowerCase(), p = cleanPhone(d.phone); return alias.get(e) || alias.get(p) || e || p; };

  const paid = new Map<string, number>();
  for (const d of deals) if (d.state === "paid") { const k = keyFor(d); if (k) paid.set(k, Math.max(paid.get(k) || 0, dayOf(d.date))); }
  const leads = new Map<string, Lead>(), future = { expected: 0, buyers: 0, people: 0 };
  if (enough) for (const b of buyers) {
    const x = momentOf(b, today); if (!x) continue;
    const p = chance(m, x), expected = p * x.ticket * m.factor;
    if (!o.mine || o.mine(b.seller)) { future.expected += expected; future.buyers += p; future.people++; }
    const source: Source | null = x.ratio !== null && x.ratio >= 1 ? "ritmo" : b.days.length === 1 && x.since >= 30 && x.since <= 180 ? "segunda" : null;
    if (!source || (!b.email && !b.phone) || MARKETPLACE.test(b.email) || today - (paid.get(b.key) ?? -Infinity) <= HORIZON) continue;
    leads.set(b.key, { key: b.key, source, name: b.name, phone: b.phone, email: b.email, seller: b.seller, product: b.product, what: "", skus: b.sku ? [b.sku] : [], value: x.ticket, p, expected, since: x.since, rhythm: x.rhythm, orders: b.days.length, base: m.cells.get(x.cell)?.n || 0 });
  }
  for (const source of ["orcamento", "nao_pago", "carrinho"] as const) {
    const mine = deals.filter((d) => d.source === source && d.value > 0).map((d) => ({ d, key: keyFor(d), day: dayOf(d.date) })).filter((x) => x.key && Number.isFinite(x.day)).sort((a, b) => b.day - a.day);
    const rates = dealRates(mine, map, today), n = rates.reduce((a, r) => a + r.n, 0), avg = n ? rates.reduce((a, r) => a + r.hits, 0) / n : 0, done = new Set<string>();
    // Sem 30 casos já encerrados não há chance para mostrar: melhor calar do que chutar.
    const ready = rates[0].n >= 30;
    for (const { d, key, day } of mine) {
      const age = today - day, b = map.get(key);
      if (d.state || done.has(key)) continue; done.add(key);
      if (age < 0 || age > 30 || (b && b.days[b.days.length - 1] >= day) || (paid.get(key) ?? -1) >= day || MARKETPLACE.test(d.email)) continue;
      const r = rates[Math.min(4, ageCell(age))], p = ready ? (r.hits + SHRINK * avg) / (r.n + SHRINK) : 0, had = leads.get(key), expected = p * d.value;
      if (had && had.source !== "ritmo" && had.source !== "segunda" && had.expected >= expected) continue;
      leads.set(key, {
        key, source, name: d.name || b?.name || "Cliente", phone: cleanPhone(d.phone) || b?.phone || "", email: d.email.trim().toLowerCase() || b?.email || "", seller: d.seller || b?.seller || "", sellerId: d.sellerId,
        product: b?.product || "", what: d.what || "", skus: d.skus || [], ...(source === "carrinho" && d.items ? { items: d.items, at: d.date } : {}), value: d.value, p, expected, since: age, rhythm: null, orders: b?.days.length || 0, base: ready ? r.n : 0,
      });
    }
  }
  for (const l of leads.values()) if (vip.has(l.key)) l.vip = true;
  return { model: packModel(m), leads: [...leads.values()].sort((a, b) => b.expected - a.expected || b.value - a.value), future, test: o.test === false || !enough ? null : backtest(buyers, today, first, HORIZON, o.mine), enough };
}

export interface Outlook { days: number; expected: number; buyers: number; errorPct: number | null }
/** Vendas esperadas da carteira atual em 30, 60 e 90 dias, cada prazo com o erro do próprio teste, e a parte de cada vendedor em 30 dias. */
export function outlook(rows: Purchase[], now = new Date(), mine?: (seller: string) => boolean): { terms: Outlook[]; sellers: { seller: string; expected: number; clients: number }[] } {
  const today = dayOf(now.toISOString()), buyers = [...buyersOf(rows).values()], first = buyers.reduce((a, b) => Math.min(a, b.days[0]), Infinity);
  const terms: Outlook[] = [], by = new Map<string, { seller: string; expected: number; clients: number }>();
  for (const h of [30, 60, 90]) {
    const m = learn(buyers, cutsUntil(today - h, first), h);
    if (m.all.n < 100 || m.all.hits < 20) continue;
    const o: Outlook = { days: h, expected: 0, buyers: 0, errorPct: backtest(buyers, today, first, h, mine)?.errorPct ?? null };
    for (const b of buyers) {
      if (mine && !mine(b.seller)) continue;
      const x = momentOf(b, today); if (!x) continue;
      const p = chance(m, x), e = p * x.ticket * m.factor;
      o.expected += e; o.buyers += p;
      if (h !== HORIZON) continue;
      const k = b.seller || "Sem vendedor", s = by.get(k) ?? { seller: k, expected: 0, clients: 0 };
      s.expected += e; s.clients++; by.set(k, s);
    }
    terms.push(o);
  }
  return { terms, sellers: [...by.values()].sort((a, b) => b.expected - a.expected) };
}

export interface PairLike { sku: string; nome: string | null; sku_par: string; nome_par: string | null; pedidos: number; pedidos_sku: number; pedidos_par: number; total_pedidos: number }
/** Produto que mais sai junto com o que o cliente levou, só quando o par se repete além do acaso. */
export function offerFor(pairs: PairLike[], skus: string[]): { name: string; orders: number; pct: number } | null {
  const key = (s: string) => String(s).trim().toLowerCase(), has = new Set(skus.map(key));
  let best: { name: string; orders: number; pct: number } | null = null;
  for (const r of pairs) for (const [a, na, b, name] of [[r.sku, r.pedidos_sku, r.sku_par, r.nome_par], [r.sku_par, r.pedidos_par, r.sku, r.nome]] as const) {
    const n = Number(r.pedidos), lift = (n * Number(r.total_pedidos)) / Math.max(1, Number(r.pedidos_sku) * Number(r.pedidos_par)), pct = (n / Math.max(1, Number(na))) * 100;
    if (!has.has(key(a)) || has.has(key(b)) || !name || n < 3 || lift <= 1) continue;
    if (!best || pct > best.pct) best = { name, orders: n, pct };
  }
  return best;
}

/* ---------- Registro do contato e resultado ---------- */
export const CONTACT_ACTION = "recuperacao_venda";
export type Reached = "email" | "ligacao" | "whatsapp";
/** Falou de fato com o cliente (ou mandou mensagem). Lembrete e repasse não contam. */
export const reached = (h: string): h is Reached => h === "email" || h === "ligacao" || h === "whatsapp";
export type How = Reached | "sem_interesse" | "repassado" | "agendado";
/** Motivo de não comprar e por quantos dias o cliente fica fora da lista. */
export const REASONS = { depois: ["Vai comprar depois", 30], preco: ["Achou caro", 90], concorrente: ["Comprou em outro lugar", 90], sem_necessidade: ["Não precisa mais", 90], contato_errado: ["Contato errado", 365] } as const;
export type Reason = keyof typeof REASONS;
export const REST_DAYS = 15, NO_INTEREST_DAYS = 90;
/** Código curto do cliente: o registro de atividades não guarda e-mail nem telefone. */
export function leadCode(key: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) { const c = key.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
export interface Contact { code: string; source: Source; how: How; reason?: Reason; p: number; value: number; day: number; until?: number; userId?: string; codes?: string[]; /** Vendedor ausente em nome de quem o contato foi feito. */ cover?: string }
export const contactDetails = (l: Lead, how: How, reason?: Reason, until?: string): string => JSON.stringify({ c: leadCode(l.key), s: l.source, h: how, ...(reason ? { r: reason } : {}), ...(until ? { u: until } : {}), p: Math.round(l.p * 1000) / 1000, v: Math.round(l.value), ...(l.cover ? { f: l.cover } : {}) });
export function readContact(row: { details?: string | null; created_at: string; user_id?: string }): Contact | null {
  try { const d = JSON.parse(row.details || ""); return d?.c ? { code: String(d.c), source: d.s, how: d.h, reason: d.r in REASONS ? d.r : undefined, p: Number(d.p) || 0, value: Number(d.v) || 0, day: dayOf(row.created_at), until: d.u ? dayOf(d.u) || undefined : undefined, userId: row.user_id, ...(d.f ? { cover: String(d.f) } : {}), ...(Array.isArray(d.k) ? { codes: d.k.map(String) } : {}) } : null; } catch { return null; }
}
export function resting(contacts: Contact[], now = new Date()): Set<string> {
  const today = dayOf(now.toISOString());
  return new Set(contacts.filter((c) => c.how === "agendado" ? today <= (c.until ?? 0) : today - c.day < (c.how === "sem_interesse" ? (c.reason ? REASONS[c.reason][1] : NO_INTEREST_DAYS) : REST_DAYS)).flatMap((c) => [c.code, ...(c.codes || [])]));
}
export interface Outcome { contacted: number; bought: number; revenue: number; closed: number; closedBought: number; closedExpected: number }
/** Venda em até 30 dias depois do contato. A comparação com o esperado só usa contatos com os 30 dias já completos. */
export function outcomes(contacts: Contact[], rows: Purchase[], now = new Date()): Outcome {
  const today = dayOf(now.toISOString()), byCode = new Map([...buyersOf(rows).values()].map((b) => [leadCode(b.key), b])), last = new Map<string, number>();
  const o: Outcome = { contacted: 0, bought: 0, revenue: 0, closed: 0, closedBought: 0, closedExpected: 0 };
  for (const c of [...contacts].sort((a, b) => a.day - b.day)) {
    if (!reached(c.how)) continue;
    const prev = last.get(c.code);
    if (prev !== undefined && c.day - prev <= HORIZON) continue; // insistência no mesmo cliente conta como um contato só
    last.set(c.code, c.day);
    const b = byCode.get(c.code); let sold = 0;
    b?.days.forEach((d, i) => { if (d >= c.day && d <= c.day + HORIZON) sold += b.values[i]; });
    o.contacted++; if (sold > 0) { o.bought++; o.revenue += sold; }
    if (today - c.day >= HORIZON && c.p > 0) { o.closed++; o.closedExpected += c.p; if (sold > 0) o.closedBought++; }
  }
  return o;
}

export interface ContactDetail { how: ({ how: Reached } & Outcome)[]; reasons: { label: string; n: number; value: number }[] }
/** Resultado por canal e motivos de quem não vai comprar. */
export function contactDetail(contacts: Contact[], rows: Purchase[], now = new Date()): ContactDetail {
  const how = (["email", "ligacao", "whatsapp"] as const).map((h) => ({ how: h, ...outcomes(contacts.filter((c) => c.how === h), rows, now) })).filter((x) => x.contacted);
  const n = new Map<Reason, { n: number; value: number }>();
  for (const c of contacts) if (c.how === "sem_interesse" && c.reason) { const x = n.get(c.reason) ?? { n: 0, value: 0 }; x.n++; x.value += c.value; n.set(c.reason, x); }
  return { how, reasons: [...n].map(([r, x]) => ({ label: REASONS[r][0] as string, ...x })).sort((a, b) => b.n - a.n) };
}

/** Reparte os clientes de maior valor esperado: cada um vai para quem está com menos valor na mão, até `each` por pessoa. */
export function splitLeads<T extends { user_id: string }>(leads: Lead[], sellers: T[], each: number): { seller: T; leads: Lead[] }[] {
  const out = sellers.map((seller) => ({ seller, leads: [] as Lead[], sum: 0 }));
  for (const l of leads.slice(0, sellers.length * each)) {
    const free = out.filter((o) => o.leads.length < each).sort((a, b) => a.sum - b.sum || a.leads.length - b.leads.length)[0];
    free.leads.push(l); free.sum += l.expected || l.value;
  }
  return out.filter((o) => o.leads.length).map(({ seller, leads: mine }) => ({ seller, leads: mine }));
}

/* ---------- E-mail que o vendedor revisa e envia do e-mail dele ---------- */
export function emailFor(l: Lead, sellerName: string, offer = "", news = ""): { subject: string; body: string } {
  const first = /^(?:cliente|visitante)?$/i.test(l.name.trim()) ? "" : l.name.trim().split(/\s+/)[0], hi = `Olá${first ? `, ${first.charAt(0).toUpperCase()}${first.slice(1).toLowerCase()}` : ""}!`, bye = `\n\nQualquer dúvida, é só responder este e-mail.\n\n${sellerName || "Equipe de vendas"}`;
  const brl = l.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const t: Record<Source, [string, string]> = {
    carrinho: ["Seus produtos ficaram no carrinho", `Vi que você separou${l.what ? `: ${l.what}` : " alguns produtos"} no nosso site e não concluiu a compra.${news ? `\n\n${news}` : ""}\n\nFicou alguma dúvida sobre o produto, o frete ou o pagamento? Posso ajudar a finalizar. No Pix ou boleto há 10% de desconto, e no cartão dá para dividir em até 10x.`],
    nao_pago: ["Sobre o seu pedido no site", `Seu pedido ${l.what} ainda aparece sem pagamento confirmado.\n\nTeve alguma dificuldade para pagar? Se já pagou, desconsidere esta mensagem ou me avise para eu conferir.`],
    orcamento: ["Sobre o orçamento que enviamos", `Conseguiu avaliar o orçamento de ${brl} que enviamos?\n\nSe algum item, prazo ou condição não atendeu, me diga o que precisa mudar que eu verifico para você.`],
    ritmo: ["Está precisando repor alguma coisa?", `Faz um tempo desde a sua última compra com a gente${l.product ? ` (${l.product})` : ""}.\n\nEstá precisando repor ou procurando outro produto? Me diga o que precisa que eu preparo um orçamento.`],
    segunda: ["Como está o produto que você comprou?", `Queria saber se deu tudo certo com a sua compra${l.product ? ` (${l.product})` : ""}.\n\nSe precisar de acessório, reposição ou outro produto, me responda que eu te ajudo a escolher.`],
  };
  return { subject: t[l.source][0], body: `${hi}\n\n${t[l.source][1]}${offer ? `\n\nQuem compra esse produto também costuma levar: ${offer}. Se fizer sentido para você, já incluo no orçamento.` : ""}${bye}` };
}
export const mailto = (to: string, m: { subject: string; body: string }): string => `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body.replace(/\n/g, "\r\n"))}`;
