import { regionStats, normalizeUf } from "@/lib/customer-regions";
import { withCustomerKeys, type Customer, type CustomerRow } from "@/lib/customer-segments";
import { MARKETPLACE, dayOf } from "../../../supabase/functions/_shared/recovery";
import { familyOf } from "./crossSell";

const id = (s: unknown) => String(s ?? "").trim(), mean = (l: number[]) => l.reduce((a, x) => a + x, 0) / l.length;
const isoOf = (day: number) => new Date(day * 864e5).toISOString().slice(0, 10);

// ---------- Reposição programada ----------
export interface RefillSale { sku: string | null; descricao: string | null; data_pedido: string; quantidade: number | null; valor_faturavel: number | null; cliente: string | null; customer_email: string | null; customer_phone: string | null }
export interface Refill { id: string; name: string; phone: string; email: string; sku: string; product: string; times: number; every: number; last: string; next: string; qty: number; value: number; late: number }
/** Quem compra o mesmo produto com ritmo: 3 dias de compra ou mais e intervalos parecidos. Quem passou do dobro do ritmo já parou e fica fora. */
export function refills(rows: RefillSale[], agreed: Map<string, number> = new Map(), now = new Date()): Refill[] {
  const today = dayOf(now.toISOString()), m = new Map<string, { name: string; phone: string; email: string; sku: string; product: string; days: Map<number, { q: number; v: number }> }>();
  for (const r of withCustomerKeys(rows.map((s) => ({ key: "", name: id(s.cliente), phone: id(s.customer_phone), email: id(s.customer_email).toLowerCase(), s })))) {
    const sku = id(r.s.sku), d = dayOf(r.s.data_pedido); if (!sku || !Number.isFinite(d) || d > today || MARKETPLACE.test(r.email) || (!r.phone && !r.email)) continue;
    const k = `${r.key}|${sku}`, g = m.get(k) ?? { name: r.name, phone: "", email: "", sku, product: "", days: new Map() }; g.phone ||= r.phone; g.email ||= r.email; g.product ||= id(r.s.descricao);
    const x = g.days.get(d) ?? { q: 0, v: 0 }; x.q += Number(r.s.quantidade) || 0; x.v += Number(r.s.valor_faturavel) || 0; g.days.set(d, x); m.set(k, g);
  }
  const out: Refill[] = [];
  for (const g of m.values()) {
    const days = [...g.days.keys()].sort((a, b) => a - b); if (days.length < 3) continue;
    const gaps = days.slice(1).map((d, i) => d - days[i]), usual = mean(gaps), spread = Math.sqrt(mean(gaps.map((x) => (x - usual) ** 2))), fixed = agreed.get(refillKey(g.name, g.sku)), every = fixed ?? Math.round(usual), last = days[days.length - 1], since = today - last;
    if (!fixed && (usual < 7 || usual > 240 || spread / usual > 0.6 || since > usual * 2)) continue;
    const lately = days.slice(-3).map((d) => g.days.get(d)!);
    out.push({ id: refillKey(g.name, g.sku), name: g.name || g.email || g.phone, phone: g.phone, email: g.email, sku: g.sku, product: g.product || g.sku, times: days.length, every, last: isoOf(last), next: isoOf(last + every), qty: Math.max(1, Math.round(mean(lately.map((x) => x.q)))), value: mean(lately.map((x) => x.v)), late: Math.max(0, since - every) });
  }
  return out.sort((a, b) => a.next.localeCompare(b.next) || b.value - a.value);
}
export const refillKey = (name: string, sku: string) => `${name.trim().toLowerCase().replace(/\s+/g, " ").replace(/\|/g, "/")}|${sku.trim().toLowerCase()}`;
const TAG = "Reposição programada";
export const refillNote = (r: Refill, every: number) => `${TAG} | ${r.name.replace(/\|/g, "/")} | ${r.sku} | a cada ${every} dias\nCostuma levar ${r.qty} de ${r.product}. Confirme com o cliente e monte o pedido.`;
/** Lê o que já foi combinado nas tarefas do CRM. A mais nova vale. */
export function refillAgreed(tasks: { description: string | null; status: string; due_at: string | null; created_at: string }[]): { every: Map<string, number>; open: Map<string, string> } {
  const every = new Map<string, number>(), open = new Map<string, string>();
  for (const t of [...tasks].sort((a, b) => a.created_at.localeCompare(b.created_at))) { const x = String(t.description || "").match(/^Reposição programada \| (.+?) \| (.+?) \| a cada (\d+) dias/); if (!x) continue; const k = refillKey(x[1], x[2]); every.set(k, +x[3]); if (t.status === "pending" || t.status === "in_progress") open.set(k, String(t.due_at || "").slice(0, 10)); else open.delete(k); }
  return { every, open };
}
/** Tarefa 3 dias antes da data, nunca no passado. */
export const refillDue = (last: string, every: number, now = new Date()) => isoOf(Math.max(dayOf(now.toISOString()) + 1, dayOf(last) + every - 3));

// ---------- Catálogo por cliente ----------
export interface FeedItem { product_id: string; title: string | null; price: number | null; sale_price: number | null; image_link: string | null; link: string | null }
export interface CatalogItem { sku: string; name: string; full: number; image: string; link: string; why: string }
/** O que mostrar: o que já comprou, o que combina e o que é do mesmo tipo, só com estoque, preço e link. */
export function catalogItems(feed: FeedItem[], stock: Map<string, number>, bought: { sku: string; name: string }[], offers: { family: string }[], max = 12): CatalogItem[] {
  const skus = new Set(bought.map((b) => id(b.sku)).filter(Boolean)), own = new Set(bought.map((b) => familyOf(b.name)).filter(Boolean)), next = new Set(offers.map((o) => o.family)), groups: CatalogItem[][] = [[], [], []];
  for (const f of feed) {
    const sku = id(f.product_id), full = Number(f.price) || 0, name = id(f.title); if (!sku || !name || !(full > 0) || !((stock.get(sku) ?? 0) > 0) || !/^https:\/\//.test(f.link || "")) continue;
    const fam = familyOf(name), at = skus.has(sku) ? 0 : next.has(fam) ? 1 : own.has(fam) ? 2 : -1; if (at < 0) continue;
    groups[at].push({ sku, name, full, image: /^https:\/\//.test(f.image_link || "") ? f.image_link! : "", link: f.link!, why: ["Você já comprou", "Combina com o que você compra", "Do mesmo tipo"][at] });
  }
  groups.forEach((g) => g.sort((a, b) => (stock.get(b.sku) || 0) - (stock.get(a.sku) || 0)));
  const out: CatalogItem[] = []; // reveza os grupos para o catálogo não ficar de um tipo só
  for (let i = 0; out.length < max && groups.some((g) => g.length > i); i++) for (const g of groups) if (g[i] && out.length < max) out.push(g[i]);
  return out;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const priceLines = (full: number) => ({ ten: money(Math.ceil((full / 10) * 100) / 100), pix: money(Math.round(full * 90) / 100), full: money(full) });
/** Página pronta para imprimir ou salvar em PDF. Preços do site: até 10x no valor cheio, 10% a menos no Pix ou boleto. */
export function catalogHtml(customer: string, seller: string, items: CatalogItem[], today = new Date()): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(`Catálogo ${customer}`)}</title><style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:14px/1.4 Arial,sans-serif;color:#1d1d1f;margin:0;padding:16px}h1{font-size:22px;margin:0}header{border-bottom:3px solid #c5a059;padding-bottom:10px;margin-bottom:14px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}article{border:1px solid #ddd;border-radius:8px;padding:10px;break-inside:avoid;display:flex;flex-direction:column}img{width:100%;height:120px;object-fit:contain}h2{font-size:13px;margin:6px 0;flex:1;overflow-wrap:anywhere}small{color:#666}b{font-size:16px}a{color:#7a5b1e;font-weight:bold}footer{margin-top:16px;color:#555;font-size:12px}</style></head><body><header><h1>Seleção para ${esc(customer)}</h1><small>${today.toLocaleDateString("pt-BR")}${seller ? ` · ${esc(seller)}` : ""}</small></header><main>${items.map((i) => { const p = priceLines(i.full); return `<article>${i.image ? `<img src="${esc(i.image)}" alt="">` : ""}<small>${esc(i.why)}</small><h2>${esc(i.name)}</h2><b>${p.pix}</b><small>no Pix ou boleto</small><span>ou 10x de ${p.ten}</span><small>total ${p.full}</small><a href="${esc(i.link)}">Ver no site</a></article>`; }).join("")}</main><footer>Preços do site em ${today.toLocaleDateString("pt-BR")}, sujeitos a mudança e ao estoque. O frete é calculado para o seu CEP.</footer></body></html>`;
}

// ---------- Contêiner ----------
/** Medidas por unidade usam 3 ou mais casas ("0,025"): aqui a última vírgula ou ponto é sempre o decimal. */
export function decimal(v: unknown): number | null {
  const s = String(v ?? "").replace(/[^\d.,-]/g, ""), at = Math.max(s.lastIndexOf(","), s.lastIndexOf(".")); if (!/\d/.test(s)) return null;
  const n = at < 0 ? Number(s) : Number(`${s.slice(0, at).replace(/[.,]/g, "")}.${s.slice(at + 1)}`); return Number.isFinite(n) && n > 0 ? n : null;
}
export interface BoxNeed { sku: string; name: string; supplier: string; qty: number; extra: number; orderIn: number; unitUsd: number | null; cbm: number | null; kg: number | null; price: number | null; sized?: boolean }
export interface BoxLine { sku: string; name: string; supplier: string; qty: number; extra: number; cbm: number; kg: number; usd: number; wanted: number; sized?: boolean }
export interface Box { lines: BoxLine[]; cbm: number; kg: number; usd: number; sale: number; noSize: BoxNeed[]; noCost: BoxNeed[]; out: BoxNeed[]; noWeight: number; stop: "espaço" | "peso" | "dinheiro" | "" }
export const BOXES = [{ id: "20", name: "20 pés", cbm: 28, kg: 21500 }, { id: "40", name: "40 pés", cbm: 58, kg: 26500 }, { id: "40hc", name: "40 pés alto", cbm: 68, kg: 26500 }];
/** Primeiro o que falta antes; depois completa o espaço com o que rende mais venda por m³, até a quantidade extra. */
export function fillBox(needs: BoxNeed[], size: { cbm: number; kg: number }, budgetUsd: number): Box {
  const noSize = needs.filter((n) => !n.cbm), noCost = needs.filter((n) => n.cbm && !n.unitUsd), ok = needs.filter((n) => n.cbm && n.unitUsd), m = new Map<string, BoxLine>(), left = { cbm: size.cbm, kg: size.kg, usd: budgetUsd > 0 ? budgetUsd : Infinity }; let stop: Box["stop"] = "";
  const put = (n: BoxNeed, want: number, extra: boolean) => {
    const by: [Box["stop"], number][] = [["espaço", left.cbm / n.cbm!], ["peso", n.kg ? left.kg / n.kg : Infinity], ["dinheiro", left.usd / n.unitUsd!]], [why, max] = by.reduce((a, b) => (b[1] < a[1] ? b : a)), q = Math.max(0, Math.min(want, Math.floor(max + 1e-9)));
    if (q < want && !stop) stop = why; if (!q) return;
    left.cbm -= q * n.cbm!; left.kg -= q * (n.kg || 0); left.usd -= q * n.unitUsd!;
    const l = m.get(n.sku) ?? { sku: n.sku, name: n.name, supplier: n.supplier, qty: 0, extra: 0, cbm: 0, kg: 0, usd: 0, wanted: n.qty, sized: n.sized }; l.qty += q; if (extra) l.extra += q; l.cbm += q * n.cbm!; l.kg += q * (n.kg || 0); l.usd += q * n.unitUsd!; m.set(n.sku, l);
  };
  const worth = (n: BoxNeed) => (n.price || 0) / n.cbm!;
  [...ok].sort((a, b) => a.orderIn - b.orderIn || worth(b) - worth(a)).forEach((n) => put(n, n.qty, false));
  ok.filter((n) => n.extra > 0 && n.price).sort((a, b) => worth(b) - worth(a)).forEach((n) => put(n, n.extra, true));
  const lines = [...m.values()], price = new Map(ok.map((n) => [n.sku, n.price || 0]));
  return { lines, cbm: size.cbm - left.cbm, kg: size.kg - left.kg, usd: lines.reduce((a, l) => a + l.usd, 0), sale: lines.reduce((a, l) => a + l.qty * price.get(l.sku)!, 0), noSize, noCost, out: ok.filter((n) => (m.get(n.sku)?.qty || 0) < n.qty), noWeight: ok.filter((n) => !n.kg && m.has(n.sku)).length, stop };
}

// ---------- Defeitos por lote ----------
export interface Lot { sku: string; name: string; supplier: string; order: string; arrived: string; qty: number }
export interface LotSale { sku: string; date: string; qty: number; back: boolean }
export interface LotRow extends Lot { sold: number; returned: number; rate: number; usual: number; flag: boolean; value: number }
/** Cada venda conta para o último lote que já tinha chegado. Só acusa com 3 devoluções ou mais e diferença maior que o acaso. */
export function lotDefects(lots: Lot[], sales: LotSale[], unit: Map<string, number> = new Map()): LotRow[] {
  const by = new Map<string, Lot[]>();
  for (const l of lots) { if (!l.sku || !l.arrived) continue; const g = by.get(l.sku) ?? [], same = g.find((x) => x.order === l.order && x.arrived === l.arrived); if (same) same.qty += l.qty; else g.push({ ...l }); by.set(l.sku, g); }
  by.forEach((g) => g.sort((a, b) => a.arrived.localeCompare(b.arrived)));
  const count = new Map<Lot, { s: number; b: number }>(), all = { s: 0, b: 0 };
  for (const s of sales) {
    all.s += s.qty; if (s.back) all.b += s.qty; const g = by.get(s.sku); if (!g) continue;
    let lot: Lot | undefined; for (const l of g) if (l.arrived <= s.date) lot = l; if (!lot) continue;
    const c = count.get(lot) ?? { s: 0, b: 0 }; c.s += s.qty; if (s.back) c.b += s.qty; count.set(lot, c);
  }
  const out: LotRow[] = [];
  for (const g of by.values()) for (const l of g) {
    const c = count.get(l); if (!c?.s) continue;
    const rest = g.filter((x) => x !== l).reduce((a, x) => { const y = count.get(x); return { s: a.s + (y?.s || 0), b: a.b + (y?.b || 0) }; }, { s: 0, b: 0 }), base = rest.s >= 30 ? rest : { s: all.s - c.s, b: all.b - c.b };
    const usual = base.s ? base.b / base.s : 0, rate = c.b / c.s, expected = usual * c.s;
    out.push({ ...l, sold: c.s, returned: c.b, rate: rate * 100, usual: usual * 100, flag: base.s >= 30 && c.b >= 3 && c.b - expected > 2 * Math.sqrt(Math.max(expected, 0.5)) && rate > usual * 1.5, value: c.b * (unit.get(l.sku) || 0) });
  }
  return out.sort((a, b) => Number(b.flag) - Number(a.flag) || b.returned - a.returned);
}
export const claimText = (l: LotRow) => `Hello,\n\nWe are reviewing quality for the product below:\n\nProduct: ${l.name}\nSKU: ${l.sku}\nOrder: ${l.order || "-"}\nReceived in our warehouse: ${l.arrived}\nUnits sold from this batch: ${l.sold}\nUnits returned: ${l.returned} (${l.rate.toFixed(1)}%)\nUsual return rate: ${l.usual.toFixed(1)}%\n\nPlease check the production records of this batch and tell us the cause, the corrective action and the compensation for the defective units. We can send photos.\n\nThank you.`;

// ---------- Nova região ----------
export interface Region { uf: string; customers: number; yearly: number; growth: number | null; freightPct: number | null; stopped: number; repeat: number; cities: { name: string; yearly: number; customers: number }[]; idea: string; why: string }
export interface RegionRow extends CustomerRow { freight?: number; company?: string }
/** Quanto cada estado compra por ano, quanto o frete pesa e qual passo faz sentido. Usa 24 meses de vendas. */
export function regionStudy(rows: RegionRow[], customers: Customer[], now = new Date()): { list: Region[]; freightPct: number | null } {
  const today = dayOf(now.toISOString()), direct = rows.filter((r) => !MARKETPLACE.test(r.email)), stats = regionStats(customers.filter((c) => !MARKETPLACE.test(c.email))).states, m = new Map<string, { cur: number; prev: number; sale: number; freight: number }>(), nf = new Set<string>(); let oldest = Infinity;
  for (const r of direct) {
    const uf = normalizeUf(r.state), d = dayOf(r.date), g = m.get(uf) ?? { cur: 0, prev: 0, sale: 0, freight: 0 }; oldest = Math.min(oldest, d); if (!uf) continue;
    if (d > today - 365) { g.cur += r.value; g.sale += r.value; const full = String(r.order || ""), k = `${/^\d/.test(full) ? full.split("-")[0] : full}|${r.company || ""}`; if (!nf.has(k)) { nf.add(k); g.freight += r.freight || 0; } } else if (d > today - 730) g.prev += r.value;
    m.set(uf, g);
  }
  const sum = [...m.values()].reduce((a, g) => ({ s: a.s + g.sale, f: a.f + g.freight }), { s: 0, f: 0 }), usual = sum.f > 0 && sum.s ? (sum.f / sum.s) * 100 : null, total = sum.s, two = oldest <= today - 700;
  const list = [...m].filter(([uf, g]) => g.cur > 0 && stats.has(uf)).map(([uf, g]): Region => {
    const s = stats.get(uf)!, own = customers.filter((c) => normalizeUf(c.state) === uf && !MARKETPLACE.test(c.email)), c = new Map<string, { name: string; yearly: number; customers: number }>();
    for (const x of own) { if (!x.city) continue; const k = x.city.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim(), y = c.get(k) ?? { name: x.city, yearly: 0, customers: 0 }; y.yearly += x.total / 2; y.customers++; c.set(k, y); }
    const growth = two && g.prev >= 5000 ? (g.cur / g.prev - 1) * 100 : null, freightPct = g.freight > 0 ? (g.freight / g.sale) * 100 : null, share = total ? g.cur / total : 0, repeat = s.customers ? (own.filter((x) => x.orders >= 2).length / s.customers) * 100 : 0;
    const heavy = freightPct !== null && usual !== null && freightPct > usual * 1.3, few = s.customers < 20;
    const [idea, why] = few ? ["Observar", "ainda há poucos clientes para decidir"] : share >= 0.08 && heavy ? ["Estudar depósito", "compra bastante e o frete pesa mais que a média"] : s.stoppedValue / 2 > g.cur * 0.3 || repeat >= 30 ? ["Representante", s.stoppedValue / 2 > g.cur * 0.3 ? "há muito cliente parado para visitar" : "os clientes voltam a comprar"] : growth !== null && growth > 15 ? ["Anúncio na região", "está crescendo sem estrutura local"] : ["Manter como está", "nada aponta ganho claro com estrutura local"];
    return { uf, customers: s.customers, yearly: g.cur, growth, freightPct, stopped: s.stoppedValue / 2, repeat, cities: [...c.values()].sort((a, b) => b.yearly - a.yearly).slice(0, 3), idea, why };
  });
  return { list: list.sort((a, b) => b.yearly - a.yearly), freightPct: usual };
}
/** Quanto a mais a região precisa vender por mês para pagar o custo fixo. */
export const breakEven = (r: Region, monthly: number, marginPct: number) => { if (!(monthly > 0) || !(marginPct > 0)) return null; const need = monthly / (marginPct / 100); return { need, growth: r.yearly > 0 ? (need / (r.yearly / 12)) * 100 : null }; };
