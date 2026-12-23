// Licitações do PNCP (sem rede, para poder ser testada).
export interface Tender { id: string; title: string; text: string; org: string; place: string; uf: string; kind: string; until: string; days: number | null; link: string; terms: string[]; key: { cnpj: string; year: string; seq: string } }
export interface TenderItem { n: number; text: string; qty: number; unit: string; price: number | null; total: number | null; small: boolean; match: boolean }
export const plainText = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Todas as palavras do termo, no singular ou plural. */
export const hasTerm = (text: string, term: string) => { const words = plainText(text).split(" "); return plainText(term).split(" ").filter((w) => w.length > 2).every((w) => { const root = w.replace(/(oes|ao|es|s)$/, ""); return words.some((x) => x === w || (root.length > 3 && x.startsWith(root) && x.length <= root.length + 3)); }); };
/** O portal já devolveu os campos com sublinhado e com maiúscula: aceita os dois. */
const f = (r: any, name: string) => r?.[name] ?? r?.[name.replace(/_([a-z])/g, (_: string, c: string) => c.toUpperCase())] ?? "";

export function readTender(r: any, term: string, now = new Date()): Tender | null {
  const m = String(r?.item_url || r?.itemUrl || "").match(/(\d{14})\/(\d{4})\/(\d+)/), cnpj = m?.[1] || String(f(r, "orgao_cnpj")).replace(/\D/g, ""), year = m?.[2] || String(f(r, "ano")), seq = m?.[3] || String(f(r, "numero_sequencial")).replace(/^0+/, "");
  if (cnpj.length !== 14 || !/^\d{4}$/.test(year) || !/^\d+$/.test(seq) || r?.cancelado === true) return null;
  // O portal informa a hora de Brasília, sem fuso.
  const raw = String(f(r, "data_fim_vigencia")), end = raw ? new Date(/Z|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.length === 10 ? `${raw}T23:59:59` : raw}-03:00`) : null, ok = end && !Number.isNaN(end.getTime()) ? end : null;
  if (ok && ok < now) return null;
  return { id: `${cnpj}-${year}-${seq}`, title: String(r.title || "Edital").slice(0, 160), text: String(r.description || "").replace(/\s+/g, " ").trim().slice(0, 600), org: String(f(r, "orgao_nome")).slice(0, 160), place: String(f(r, "municipio_nome")).slice(0, 80), uf: String(r.uf || "").slice(0, 2).toUpperCase(), kind: String(f(r, "modalidade_licitacao_nome")).slice(0, 60), until: ok ? ok.toISOString() : "", days: ok ? Math.floor((ok.getTime() - now.getTime()) / 86400_000) : null, link: `https://pncp.gov.br/app/editais/${cnpj}/${year}/${seq}`, terms: [term], key: { cnpj, year, seq } };
}
/** O mesmo edital achado por dois termos aparece uma vez. Vêm antes os que citam o produto no objeto, depois os que vencem primeiro. */
export function mergeTenders(list: Tender[]): Tender[] {
  const m = new Map<string, Tender>(); for (const t of list) { const x = m.get(t.id); if (x) x.terms = [...new Set([...x.terms, ...t.terms])]; else m.set(t.id, { ...t }); }
  const named = (t: Tender) => Number(t.terms.some((w) => hasTerm(`${t.title} ${t.text}`, w)));
  return [...m.values()].sort((a, b) => named(b) - named(a) || (a.days ?? 999) - (b.days ?? 999));
}
export function readItems(list: any[], terms: string[]): TenderItem[] {
  return list.map((i): TenderItem => { const price = Number(i.valorUnitarioEstimado) || null, qty = Number(i.quantidade) || 0; return { n: Number(i.numeroItem) || 0, text: String(i.descricao || "").replace(/\s+/g, " ").trim().slice(0, 400), qty, unit: String(i.unidadeMedida || "").slice(0, 30), price: i.orcamentoSigiloso ? null : price, total: i.orcamentoSigiloso ? null : Number(i.valorTotal) || (price ? price * qty : null), small: /exclusiv/i.test(String(i.tipoBeneficioNome || "")), match: terms.some((t) => hasTerm(String(i.descricao || ""), t)) }; }).sort((a, b) => Number(b.match) - Number(a.match) || a.n - b.n);
}
