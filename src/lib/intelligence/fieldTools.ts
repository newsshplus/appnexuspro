import type { Customer } from "@/lib/customer-segments";
import { isCountableSale, saleValue } from "@/lib/salesRules";
import { MARKETPLACE } from "../../../supabase/functions/_shared/recovery";

// ---------- Frete cobrado a mais ----------
export interface FreightRow { id: string; numero_nf: string; transportadora: string | null; valor_cotacao: number | null; valor_pago_transportadora: number | null; valor_frete_cliente: number | null; numero_conhecimento: string | null; data_emissao: string; empresa: string | null }
export interface OverRow { id: string; nf: string; cte: string; date: string; quoted: number; paid: number; diff: number }
export interface OverCarrier { name: string; total: number; list: OverRow[]; checked: number; ratio: number }
/** Só compara nota com cotação e valor pago preenchidos. Diferença pequena (até R$ 5 ou 3%) é arredondamento. */
export function freightOver(rows: FreightRow[], from = ""): { carriers: OverCarrier[]; total: number; checked: number; missing: number } {
  const m = new Map<string, { name: string; list: OverRow[]; checked: number; quoted: number; paid: number }>(); let checked = 0, missing = 0;
  for (const r of rows) {
    if (from && r.data_emissao < from) continue;
    const q = Number(r.valor_cotacao) || 0, p = Number(r.valor_pago_transportadora) || 0, name = String(r.transportadora || "").trim(); if (!name || /retir/i.test(name)) continue;
    if (!q || !p) { missing++; continue; }
    const k = name.toUpperCase(), g = m.get(k) ?? { name, list: [], checked: 0, quoted: 0, paid: 0 }, diff = p - q; checked++; g.checked++; g.quoted += q; g.paid += p;
    if (diff > Math.max(5, q * 0.03)) g.list.push({ id: r.id, nf: r.numero_nf, cte: r.numero_conhecimento || "", date: r.data_emissao, quoted: q, paid: p, diff });
    m.set(k, g);
  }
  const carriers = [...m.values()].filter((g) => g.list.length).map((g) => ({ name: g.name, total: g.list.reduce((a, r) => a + r.diff, 0), list: g.list.sort((a, b) => b.diff - a.diff), checked: g.checked, ratio: (g.paid / g.quoted - 1) * 100 })).sort((a, b) => b.total - a.total);
  return { carriers, total: carriers.reduce((a, c) => a + c.total, 0), checked, missing };
}

// ---------- Outlet fechado ----------
export interface OutletItem { sku: string; name: string; price: number; offer: number; cost: number | null; qty: number; loss: boolean }
export interface OutletGuest { name: string; phone: string; email: string; total: number; items: { sku: string; why: string }[] }
export function outletItems(rows: { sku: string; name: string; price: number | null; qty: number }[], cost: Map<string, number>, pct: number): OutletItem[] {
  return rows.filter((r) => r.price).map((r) => { const offer = Math.round(r.price! * (100 - pct)) / 100, c = cost.get(r.sku) ?? null; return { sku: r.sku, name: r.name, price: r.price!, offer, cost: c, qty: r.qty, loss: c !== null && offer < c }; });
}
/** Junta por cliente quem tem motivo para receber: deixou no carrinho ou comprou algo do mesmo tipo. Um convite por pessoa. */
export function outletGuests(items: { sku: string; people: { name: string; phone: string; email?: string; total?: number; why: string }[] }[], max = 60): OutletGuest[] {
  const m = new Map<string, OutletGuest>(), alias = new Map<string, string>();
  for (const i of items) for (const p of i.people) {
    const ids = [p.phone && `t${p.phone}`, p.email && `e${p.email}`].filter(Boolean) as string[]; if (!ids.length) continue;
    const k = ids.map((x) => alias.get(x)).find(Boolean) || ids[0], g = m.get(k) ?? { name: "", phone: "", email: "", total: 0, items: [] }; ids.forEach((x) => alias.set(x, k));
    g.name ||= p.name; g.phone ||= p.phone; g.email ||= p.email || ""; g.total = Math.max(g.total, p.total || 0);
    if (!g.items.some((x) => x.sku === i.sku)) g.items.push({ sku: i.sku, why: p.why }); m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.items.length - a.items.length || b.total - a.total).slice(0, max);
}
const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const outletText = (g: OutletGuest, items: OutletItem[], until: string): string => `Olá${g.name ? `, ${g.name.trim().split(/\s+/)[0]}` : ""}!\n\nSeparei uma condição só para alguns clientes, válida até ${until.split("-").reverse().join("/")} ou enquanto durar o estoque:\n\n${g.items.map((x) => items.find((i) => i.sku === x.sku)).filter((i): i is OutletItem => !!i).map((i) => `- ${i.name}: de ${money(i.price)} por ${money(i.offer)}`).join("\n")}\n\nO frete é calculado para o seu CEP. Quer que eu prepare a proposta?`;

// ---------- Visitas ----------
export interface VisitCity { city: string; state: string; customers: number; yearly: number; stopped: number }
export interface Visit { c: Customer; yearly: number; reason: string; score: number }
const cityKey = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
/** Quanto o cliente rende por ano, pelo ritmo dos últimos 24 meses. */
const perYear = (c: Customer) => c.total / 2;
export function visitCities(list: Customer[]): VisitCity[] {
  const m = new Map<string, VisitCity>();
  for (const c of list) { if (!c.city || MARKETPLACE.test(c.email)) continue; const k = `${cityKey(c.city)}|${c.state}`, g = m.get(k) ?? { city: c.city, state: c.state || "", customers: 0, yearly: 0, stopped: 0 }; g.customers++; g.yearly += perYear(c); if (c.daysSince >= 120) g.stopped += perYear(c); m.set(k, g); }
  return [...m.values()].sort((a, b) => b.yearly - a.yearly);
}
/** Quem vale a visita na cidade: rende mais e está parando. Quem comprou há menos de 15 dias fica por último. */
export function visitsIn(list: Customer[], city: string, state: string): Visit[] {
  return list.filter((c) => cityKey(c.city) === cityKey(city) && (c.state || "") === state && !MARKETPLACE.test(c.email)).map((c) => {
    const yearly = perYear(c), many = c.orders >= 3, w = c.daysSince < 15 ? 0.2 : many && c.daysSince >= 90 ? 1.5 : 1;
    return { c, yearly, score: yearly * w, reason: many && c.daysSince >= 90 ? `Comprava sempre e parou há ${c.daysSince} dias` : c.daysSince < 15 ? "Comprou há poucos dias" : many ? `Compra sempre; última há ${c.daysSince} dias` : `${c.orders === 1 ? "1 compra" : "2 compras"}; última há ${c.daysSince} dias` };
  }).sort((a, b) => b.score - a.score);
}
export interface Stop { name: string; address: string; cep: string }
/** Ordena pelo CEP (vizinhos têm CEP parecido) e monta o caminho. O mapa aceita até 10 paradas. */
export function routeUrl(stops: Stop[]): string {
  const s = [...stops].filter((x) => x.address).sort((a, b) => a.cep.localeCompare(b.cep)).slice(0, 10); if (!s.length) return "";
  const last = s[s.length - 1].address, mid = s.slice(0, -1).map((x) => x.address);
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(last)}${mid.length ? `&waypoints=${encodeURIComponent(mid.join("|"))}` : ""}`;
}

// ---------- Anotação por voz ----------
const NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30 }, N = `(\\d{1,2}|${Object.keys(NUM).join("|")})`;
const WEEK = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"], MONTH = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Data de retorno dita na anotação ("ligar terça", "em 15 dias", "dia 10 de janeiro"). Vazio se não houver ou se já passou. */
export function spokenDate(text: string, now = new Date()): string {
  const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), add = (n: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)), n = (s: string) => NUM[s] ?? Number(s);
  const call = t.match(/\b(ligar|ligo|retorn\w*|falar|volt\w*|visitar|visito|chamar|cobrar|mandar|enviar|agendar|marcar)\b/); if (!call) return "";
  const s = t.slice(call.index); let m: RegExpMatchArray | null;
  if (/depois de amanha/.test(s)) return add(2);
  if (/\bamanha\b/.test(s)) return add(1);
  if ((m = s.match(new RegExp(`\\b(?:em|daqui a|dentro de) ${N} (dia|semana|mes)`)))) { if (m[2] !== "mes") return add(n(m[1]) * (m[2] === "semana" ? 7 : 1)); const d = new Date(now.getFullYear(), now.getMonth() + n(m[1]), 1), end = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(now.getDate(), end)); return iso(d); }
  const exact = (day: number, month: number | null, year: number | null) => {
    let d = new Date(year ?? now.getFullYear(), month ?? now.getMonth(), day); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (d <= today && year === null) d = month === null ? new Date(now.getFullYear(), now.getMonth() + 1, day) : new Date(now.getFullYear() + 1, month, day);
    return d.getDate() === day && d > today ? iso(d) : "";
  };
  if ((m = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) return +m[2] >= 1 && +m[2] <= 12 ? exact(+m[1], +m[2] - 1, m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : null) : "";
  if ((m = s.match(new RegExp(`\\bdia ${N}(?: de (${MONTH.join("|")}))?\\b`)))) return exact(n(m[1]), m[2] ? MONTH.indexOf(m[2]) : null, null);
  if ((m = s.match(new RegExp(`\\b(${WEEK.join("|")})\\b`)))) { const w = WEEK.indexOf(m[1]); return add((w - now.getDay() + 7) % 7 || 7); }
  return /semana que vem|proxima semana/.test(s) ? add(7) : /mes que vem|proximo mes/.test(s) ? add(30) : "";
}

// ---------- Painel de TV ----------
export interface TvSale { id: string; numero_pedido: string; data_pedido: string; vendedora: string | null; valor_faturavel: number | null; cidade: string | null; estado: string | null; empresa: string | null; [k: string]: unknown }
export interface Tv { day: string; today: number; orders: number; month: number; monthOrders: number; usual: number | null; best: { day: string; value: number } | null; rank: { name: string; today: number; month: number }[]; last: { id: string; seller: string; value: number; place: string }[] }
/** Só faturamento pela regra oficial. Não calcula meta nem comissão. */
export function tvNumbers(rows: TvSale[], today: string): Tv {
  const ok = rows.filter((r) => isCountableSale(r) && r.data_pedido.slice(0, 10) <= today), month = today.slice(0, 7), days = new Map<string, number>(), rank = new Map<string, { name: string; today: number; month: number }>(), nf = new Map<string, { id: string; seller: string; value: number; place: string }>(), all = new Set<string>();
  for (const r of ok) {
    const d = r.data_pedido.slice(0, 10), v = saleValue(r), name = String(r.vendedora || "").trim() || "Sem vendedor", full = String(r.numero_pedido || r.id), id = `${/^\d/.test(full) ? full.split("-")[0] : full}|${r.empresa || ""}`;
    days.set(d, (days.get(d) || 0) + v); if (!d.startsWith(month)) continue;
    all.add(id); const g = rank.get(name.toUpperCase()) ?? { name, today: 0, month: 0 }; g.month += v; if (d === today) { g.today += v; const x = nf.get(id) ?? { id, seller: name, value: 0, place: [r.cidade, r.estado].filter(Boolean).join("/") }; x.value += v; nf.set(id, x); } rank.set(name.toUpperCase(), g);
  }
  const sold = [...days].filter(([d, v]) => d < today && v > 0).map(([, v]) => v).sort((a, b) => a - b), top = [...days].filter(([d]) => d.startsWith(month)).sort((a, b) => b[1] - a[1])[0];
  return { day: today, today: days.get(today) || 0, orders: nf.size, month: [...days].reduce((a, [d, v]) => a + (d.startsWith(month) ? v : 0), 0), monthOrders: all.size, usual: sold.length >= 5 ? sold[Math.floor(sold.length / 2)] : null, best: top && top[1] > 0 ? { day: top[0], value: top[1] } : null, rank: [...rank.values()].sort((a, b) => b.today - a.today || b.month - a.month), last: [...nf.values()].sort((a, b) => b.value - a.value) };
}
