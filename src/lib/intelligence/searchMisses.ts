/** Junta o que foi procurado e não existia (WhatsApp, site, PDV) com os termos da loja sem resultado. Só leitura. */
export interface MissRow { term: string; source: "whatsapp" | "site" | "pdv"; created_at: string }
export interface StoreTerm { term: string; uses_count: number | null; results_count: number | null; report_date: string | null }
export interface MissGroup { key: string; term: string; chat: number; pdv: number; store: number; total: number; last: string }

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ");
const STOP = new Set(["de", "da", "do", "para", "com", "e", "a", "o"]);
/** "Chaves de impacto" = "chave impacto" = "impacto chave". */
export const termKey = (s: string) => [...new Set(norm(s).split(/\s+/).filter((w) => w && !STOP.has(w)).map((w) => (w.length > 3 && !/\d/.test(w) ? w.replace(/s$/, "") : w)))].sort().join(" ");

export function groupMisses(misses: MissRow[], store: StoreTerm[]): MissGroup[] {
  const by = new Map<string, MissGroup & { names: Map<string, number> }>();
  const get = (term: string) => {
    const key = termKey(term);
    if (!key) return null;
    if (!by.has(key)) by.set(key, { key, term, chat: 0, pdv: 0, store: 0, total: 0, last: "", names: new Map() });
    return by.get(key)!;
  };
  for (const m of misses) {
    const g = get(m.term); if (!g) continue;
    if (m.source === "pdv") g.pdv++; else g.chat++;
    g.names.set(m.term, (g.names.get(m.term) || 0) + 1);
    if (m.created_at > g.last) g.last = m.created_at;
  }
  // O contador da loja é acumulado: vale só a leitura mais recente de cada termo, e só se ela ainda não tem resultado.
  const latest = new Map<string, StoreTerm>();
  for (const s of store) { const k = s.term.trim().toLowerCase(); if (!latest.has(k) || String(s.report_date) > String(latest.get(k)!.report_date)) latest.set(k, s); }
  for (const s of latest.values()) {
    if (Number(s.results_count) !== 0 || !Number(s.uses_count)) continue;
    const g = get(s.term); if (!g) continue;
    g.store += Number(s.uses_count);
    if (String(s.report_date || "") > g.last) g.last = String(s.report_date);
  }
  return [...by.values()].map(({ names, ...g }) => ({ ...g, term: [...names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? g.term, total: g.chat + g.pdv + g.store }))
    // Quem pediu no atendimento queria comprar: pesa mais do que a busca acumulada da loja.
    .sort((a, b) => (b.chat + b.pdv) - (a.chat + a.pdv) || b.store - a.store);
}
