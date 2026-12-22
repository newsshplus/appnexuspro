import type { Customer, CustomerRow } from "@/lib/customer-segments";

/** Posição de cada UF numa grade (mapa em blocos do Brasil): [linha, coluna]. */
export const UF_GRID: Record<string, [number, number]> = {
  RR: [0, 2], AP: [0, 5], AM: [1, 1], PA: [1, 4], MA: [1, 5], CE: [1, 6], RN: [1, 7],
  AC: [2, 0], RO: [2, 2], TO: [2, 4], PI: [2, 5], PB: [2, 6], PE: [2, 7], MT: [3, 3], DF: [3, 4], BA: [3, 5], SE: [3, 6], AL: [3, 7],
  MS: [4, 3], GO: [4, 4], MG: [4, 5], ES: [4, 6], SP: [5, 4], RJ: [5, 5], PR: [6, 4], SC: [7, 4], RS: [8, 3],
};
const NAMES: Record<string, string> = {
  acre: "AC", alagoas: "AL", amapa: "AP", amazonas: "AM", bahia: "BA", ceara: "CE", "distrito federal": "DF", "espirito santo": "ES", goias: "GO", maranhao: "MA",
  "mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG", para: "PA", paraiba: "PB", parana: "PR", pernambuco: "PE", piaui: "PI", "rio de janeiro": "RJ",
  "rio grande do norte": "RN", "rio grande do sul": "RS", rondonia: "RO", roraima: "RR", "santa catarina": "SC", "sao paulo": "SP", sergipe: "SE", tocantins: "TO",
};
const plain = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
/** "SP", "sp " e "São Paulo" viram SP. Vazio se não for um estado brasileiro. */
export function normalizeUf(raw: unknown): string {
  const s = String(raw ?? "").trim();
  const up = s.toUpperCase();
  return UF_GRID[up] ? up : NAMES[plain(s)] ?? "";
}

export const STOPPED_DAYS = 120;
export interface RegionStats { name: string; customers: number; active: number; stopped: number; stoppedValue: number; total: number; perCustomer: number }
const stats = (name: string, list: Customer[]): RegionStats => {
  const stopped = list.filter((c) => c.daysSince >= STOPPED_DAYS), total = list.reduce((a, c) => a + c.total, 0);
  return { name, customers: list.length, active: list.length - stopped.length, stopped: stopped.length, stoppedValue: stopped.reduce((a, c) => a + c.total, 0), total, perCustomer: list.length ? total / list.length : 0 };
};
const groupBy = (list: Customer[], key: (c: Customer) => string) => {
  const m = new Map<string, Customer[]>();
  list.forEach((c) => { const k = key(c); (m.get(k) ?? m.set(k, []).get(k)!).push(c); });
  return m;
};

export function regionStats(all: Customer[]): { states: Map<string, RegionStats>; unknown: number } {
  const g = groupBy(all, (c) => normalizeUf(c.state));
  return { unknown: g.get("")?.length ?? 0, states: new Map([...g.entries()].filter(([k]) => k).map(([k, l]) => [k, stats(k, l)])) };
}

/** Cidades de um estado, da que tem mais dinheiro parado para a que tem menos. Junta "São Paulo" e "SAO PAULO". */
export function cityStats(all: Customer[], uf: string): RegionStats[] {
  const g = groupBy(all.filter((c) => normalizeUf(c.state) === uf), (c) => plain(c.city || ""));
  return [...g.values()].map((l) => stats(l.find((c) => c.city)?.city || "Cidade não informada", l)).sort((a, b) => b.stoppedValue - a.stoppedValue || b.total - a.total);
}

export const stoppedCustomers = (all: Customer[], uf: string) => all.filter((c) => normalizeUf(c.state) === uf && c.daysSince >= STOPPED_DAYS);

export interface RegionTrend { uf: string; cur: number; prev: number; lastYear: number | null; pct: number | null; yoy: number | null }
/** Faturado por estado nos últimos N dias, contra os N anteriores e o mesmo período do ano passado (só se o histórico alcançar). */
export function regionTrend(rows: CustomerRow[], now = new Date(), days = 90, minBase = 1000): RegionTrend[] {
  const DAY = 86400000, today = Date.parse(now.toISOString().slice(0, 10));
  const oldest = rows.reduce((a, r) => (r.date < a ? r.date : a), "9999"), hasYear = Date.parse(oldest) <= today - (365 + days - 1) * DAY;
  const m = new Map<string, { cur: number; prev: number; ly: number }>();
  for (const r of rows) {
    const uf = normalizeUf(r.state); if (!uf) continue;
    const age = Math.floor((today - Date.parse(r.date.slice(0, 10))) / DAY), s = m.get(uf) ?? m.set(uf, { cur: 0, prev: 0, ly: 0 }).get(uf)!;
    if (age < days) s.cur += r.value; else if (age < 2 * days) s.prev += r.value;
    if (age >= 365 && age < 365 + days) s.ly += r.value;
  }
  // Base pequena daria "+900%" por causa de um pedido só.
  const change = (a: number, b: number) => (b >= minBase ? (a / b - 1) * 100 : null);
  return [...m].map(([uf, s]) => ({ uf, cur: s.cur, prev: s.prev, lastYear: hasYear ? s.ly : null, pct: change(s.cur, s.prev), yoy: hasYear ? change(s.cur, s.ly) : null }));
}
