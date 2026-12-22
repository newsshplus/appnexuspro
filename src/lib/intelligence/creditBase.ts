import { cleanPhone } from "@/lib/customer-segments";
import { MARKETPLACE, dayOf } from "../../../supabase/functions/_shared/recovery";
import { MARKET, companyKey, type CreditSale } from "./creditLimit";

/** Venda como sai de loadPurchaseRows. */
export interface BaseRow extends CreditSale { phone?: string; order?: string; state?: string; city?: string; seller?: string; kind?: string; origin?: string; company?: string }
export interface Buyer { key: string; name: string; state: string; rows: BaseRow[]; /** Códigos antigos (e-mail, telefone, nome), para respeitar atrasos já marcados. */ old: string[] }
export interface CreditBase { buyers: Buyer[]; left: { pf: number; unknown: number; market: number; noName: number; repeated: number } }

const plain = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const COMPANY = /\b(ltda|me|epp|eireli|mei|s\/?a|cia|industria|comercio|comercial|construtora|condominio|associacao|prefeitura|municipio|cooperativa)\b/;
const GENERIC = /^(consumidor|cliente|diversos|nao informado|sem nome|venda|balcao)\b/;
/** Pessoa jurídica pela coluna da planilha; sem ela, só quando o nome mostra. */
export function buyerKind(r: { kind?: string; name: string }): "pj" | "pf" | "" {
  const k = plain(r.kind); if (/^(pj|j)\b|jur/.test(k)) return "pj"; if (/^(pf|f)\b|fis/.test(k)) return "pf";
  return COMPANY.test(plain(r.name)) ? "pj" : "";
}
export const isMarket = (r: BaseRow) => MARKETPLACE.test(r.email || "") || MARKET.test(`${r.channel || ""} ${r.origin || ""}`);
/** Mesma nota gravada duas vezes (a segunda recebe um sufixo no número) conta uma vez só. */
export function withoutRepeats(rows: BaseRow[]): { rows: BaseRow[]; repeated: number } {
  const seen = new Map<string, string>(), out: BaseRow[] = [];
  for (const r of rows) {
    const full = String(r.order || ""), base = /^\d/.test(full) ? full.split("-")[0] : full, k = `${base}|${plain(r.company)}|${(r as any).line || ""}|${r.date}|${r.value}|${companyKey(r.name)}`, was = base ? seen.get(k) : undefined;
    if (was !== undefined && was !== full) continue;
    if (base) seen.set(k, full); out.push(r);
  }
  return { rows: out, repeated: rows.length - out.length };
}
export const buyerKey = (name: string, state?: string) => `emp:${companyKey(name)}|${String(state || "").trim().toUpperCase()}`;
const oldKeys = (r: BaseRow) => [r.key, r.email || "", cleanPhone(r.phone), plain(r.name)].filter(Boolean);

/**
 * Quem comprou, para fins de crédito: razão social + estado, como está na nota. E-mail e telefone não servem aqui, porque o contato da loja
 * ou do vendedor aparece em pedidos de várias empresas e somaria compras de clientes diferentes.
 */
export function creditBase(all: BaseRow[], now = new Date()): CreditBase {
  const today = dayOf(now.toISOString()), left = { pf: 0, unknown: 0, market: 0, noName: 0, repeated: 0 }, m = new Map<string, Buyer & { set: Set<string> }>(), u = withoutRepeats(all); left.repeated = u.repeated;
  for (const r of u.rows) {
    if (!(r.value > 0) || dayOf(r.date) > today) continue;
    if (isMarket(r)) { left.market++; continue; }
    const name = companyKey(r.name); if (name.length < 5 || !/[A-Z]{3}/.test(name) || GENERIC.test(plain(r.name)) || MARKET.test(r.name)) { left.noName++; continue; }
    const kind = buyerKind(r); if (kind !== "pj") { left[kind || "unknown"]++; continue; }
    const key = buyerKey(r.name, r.state), b = m.get(key) ?? { key, name: r.name, state: String(r.state || "").trim().toUpperCase(), rows: [], old: [], set: new Set<string>() };
    b.rows.push({ ...r, key }); oldKeys(r).forEach((k) => b.set.add(k)); m.set(key, b);
  }
  return { buyers: [...m.values()].map(({ set, ...b }) => ({ ...b, old: [...set] })), left };
}

/** Compras da empresa consultada: mesma razão social e mesmo estado. Nome fantasia só vale na mesma cidade, porque se repete muito. */
export function salesOf(all: BaseRow[], c: { legal: string; trade: string; state: string; city: string }): { rows: BaseRow[]; elsewhere: { state: string; value: number }[]; old: string[] } {
  const legal = companyKey(c.legal), trade = companyKey(c.trade), uf = plain(c.state), city = plain(c.city), rows: BaseRow[] = [], away = new Map<string, number>(), old = new Set<string>();
  for (const r of withoutRepeats(all).rows) {
    if (!(r.value > 0) || isMarket(r)) continue;
    const n = companyKey(r.name), st = plain(r.state);
    if (legal.length >= 5 && n === legal) { if (!uf || !st || st === uf) { rows.push(r); oldKeys(r).forEach((k) => old.add(k)); } else away.set(st.toUpperCase(), (away.get(st.toUpperCase()) || 0) + r.value); }
    else if (trade.length >= 5 && n === trade && uf && st === uf && city && plain(r.city) === city && buyerKind(r) !== "pf") { rows.push(r); oldKeys(r).forEach((k) => old.add(k)); }
  }
  return { rows, elsewhere: [...away].map(([state, value]) => ({ state, value })), old: [...old] };
}

export interface Proof { date: string; order: string; seller: string; state: string; value: number }
/** As notas por trás do total, para conferir uma a uma. */
export function proofOf(rows: BaseRow[], days = 365, now = new Date()): Proof[] {
  const today = dayOf(now.toISOString()), m = new Map<string, Proof>();
  for (const r of rows) {
    const d = dayOf(r.date); if (d <= today - days || d > today || !(r.value > 0)) continue;
    const full = String(r.order || ""), order = /^\d/.test(full) ? full.split("-")[0] : full.startsWith("SHEET-") ? "" : full, k = `${r.date.slice(0, 10)}|${full.startsWith("SHEET-") ? full : order}|${r.company || ""}`, p = m.get(k);
    if (p) p.value += r.value; else m.set(k, { date: r.date.slice(0, 10), order, seller: r.seller || "", state: r.state || "", value: r.value });
  }
  return [...m.values()].sort((a, b) => b.date.localeCompare(a.date));
}
