import { MARKETPLACE, dayOf } from "../../../supabase/functions/_shared/recovery";

export interface CreditSale { key: string; name: string; email: string; date: string; value: number; channel?: string }
export interface Analysis { company_name: string | null; document_type: string; verdict: string; created_at: string; snapshot?: any }
export interface LimitRow { key: string; name: string; limit: number; year: number; monthly: number; biggest: number; buys: number; months: number; falling: boolean; why: string[]; analysis: "ok" | "vencida" | "falta" | "cpf"; bureau: number | null; blocked: boolean }

export const MARKET = /mercado ?liv|\bmeli\b|amazon|shopee|magalu|magazine|americanas|b2w|tiktok|casas ?bahia|via ?varejo|madeira ?madeira/i;
const FACTOR: Record<string, number> = { aprovado: 1, aprovado_com_ressalvas: 0.7, em_atencao: 0.4, reprovado: 0 };
export const companyKey = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\b(LTDA|ME|EPP|EIRELI|MEI|SA|S A|CIA)\b/g, " ").replace(/\s+/g, " ").trim();
export const VALID_DAYS = 180;

const ORDER_ONLY = ["abaixo_do_piso", "sem_entrada", "prazo_acima_da_faixa", "sem_limite_disponivel", "acima_do_limite_bureau"];
/** Quanto a última análise reduz o crédito. Barrar pelo valor, pela entrada ou pelo prazo fala daquele pedido, não da empresa. */
export function verdictFactor(a: Analysis | null | undefined): number {
  if (!a) return 1;
  const p = a.snapshot?.policy, codes = [...(p?.violations || []), ...(p?.alerts || [])].map((v: any) => v?.code);
  if ((a.verdict === "reprovado" ? codes.includes("abaixo_do_piso") : a.verdict === "em_atencao" && codes.some((c) => ORDER_ONLY.includes(c))) && !codes.includes("restricoes") && !codes.includes("pessoa_fisica") && p?.riskClass !== "muito elevado") return 0.7;
  return FACTOR[a.verdict] ?? 1;
}

/**
 * Limite sugerido pelo que o cliente já compra: dois meses da média do último ano, sem passar de 1,5 vez a maior compra.
 * A última análise de crédito e o limite do bureau só podem diminuir esse valor, nunca aumentar.
 */
export function creditLimits(sales: CreditSale[], analyses: Analysis[], blocked: Record<string, unknown>, code: (key: string) => string, now = new Date()): LimitRow[] {
  const today = dayOf(now.toISOString()), m = new Map<string, { name: string; days: Map<number, number> }>();
  for (const s of sales) {
    if (!s.key || !(s.value > 0) || MARKETPLACE.test(s.email || "") || MARKET.test(s.channel || "")) continue;
    const g = m.get(s.key) ?? { name: "", days: new Map() }, d = dayOf(s.date); g.name ||= s.name; g.days.set(d, (g.days.get(d) || 0) + s.value); m.set(s.key, g);
  }
  const last = new Map<string, Analysis>(); for (const a of [...analyses].sort((x, y) => x.created_at.localeCompare(y.created_at))) { const k = companyKey(a.company_name); if (k.length >= 5) last.set(k, a); }
  const out: LimitRow[] = [];
  for (const [key, g] of m) {
    const list = [...g.days], first = Math.min(...g.days.keys()), year = list.filter(([d]) => d > today - 365), buys = year.length, months = (today - first) / 30.4;
    if (buys < 3 || months < 6) continue;
    const sum = year.reduce((a, [, v]) => a + v, 0), monthly = sum / Math.min(12, months), biggest = Math.max(...year.map(([, v]) => v)), recent = year.filter(([d]) => d > today - 90).reduce((a, [, v]) => a + v, 0), falling = recent < (monthly * 3) / 2;
    const why: string[] = []; let limit = monthly * 2; why.push("dois meses da compra média");
    if (limit > biggest * 1.5) { limit = biggest * 1.5; why[0] = "1,5 vez a maior compra do ano"; }
    if (falling) { limit *= 0.7; why.push("menos 30% porque está comprando menos"); }
    const a = last.get(companyKey(g.name)), age = a ? today - dayOf(a.created_at) : Infinity, bureau = Number(a?.snapshot?.policy?.bureauLimit) || null, analysis: LimitRow["analysis"] = !a ? "falta" : a.document_type === "cpf" ? "cpf" : age > VALID_DAYS ? "vencida" : "ok";
    if (a) { const f = verdictFactor(a); if (f < 1) { limit *= f; why.push(f ? `última análise: ${a.verdict.replace(/_/g, " ")}` : "última análise reprovou"); } if (bureau && limit > bureau) { limit = bureau; why.push("limite do bureau"); } }
    if (analysis === "cpf") { limit = 0; why.push("pessoa física não compra a prazo"); }
    const stop = !!blocked[code(key)]; if (stop) { limit = 0; why.push("marcado como quem já atrasou"); }
    out.push({ key, name: g.name || "Sem nome", limit: Math.floor(limit / 100) * 100, year: sum, monthly, biggest, buys, months: Math.round(months), falling, why, analysis, bureau, blocked: stop });
  }
  return out.sort((a, b) => b.limit - a.limit || b.year - a.year);
}
