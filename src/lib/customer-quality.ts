import { cleanPhone, withCustomerKeys, buildCustomers, type Customer, type CustomerRow } from "@/lib/customer-segments";

/** Qualidade do cadastro que chega nos pedidos: só aponta problemas, nunca corrige nem une nada sozinho. */
export type QualityIssue = "sem_contato" | "sem_telefone" | "telefone_invalido" | "sem_email" | "duplicado";
export interface QualityRow extends Customer { issues: QualityIssue[]; detail: string }
export interface QualityReport { total: number; ok: number; reachableValuePct: number; counts: Record<QualityIssue, number>; rows: QualityRow[] }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function analyzeQuality(raw: CustomerRow[], now = new Date()): QualityReport {
  const keyed = withCustomerKeys(raw);
  const keysByPhone = new Map<string, Set<string>>();
  const badPhone = new Set<string>();
  for (const r of keyed) {
    const p = cleanPhone(r.phone);
    if (p) (keysByPhone.get(p) ?? keysByPhone.set(p, new Set()).get(p)!).add(r.key);
    else if (r.phone) badPhone.add(r.key);
  }
  const customers = buildCustomers(raw, now);
  const byKey = new Map(customers.map((c) => [c.key, c]));
  const counts: Record<QualityIssue, number> = { sem_contato: 0, sem_telefone: 0, telefone_invalido: 0, sem_email: 0, duplicado: 0 };
  let value = 0, reachable = 0, ok = 0;
  const rows: QualityRow[] = [];
  for (const c of customers) {
    const issues: QualityIssue[] = [];
    let detail = "";
    const hasEmail = EMAIL.test(c.email);
    if (!c.phone && !hasEmail) issues.push("sem_contato");
    if (!c.phone) issues.push(badPhone.has(c.key) ? "telefone_invalido" : "sem_telefone");
    if (!hasEmail) issues.push("sem_email");
    const same = c.phone ? [...(keysByPhone.get(c.phone) ?? [])].filter((k) => k !== c.key) : [];
    if (same.length) { issues.push("duplicado"); detail = "Mesmo telefone de: " + same.slice(0, 3).map((k) => { const o = byKey.get(k); return `${o?.name || k}${o?.email ? ` (${o.email})` : ""}`; }).join(", "); }
    value += c.total; if (c.phone) reachable += c.total;
    issues.forEach((i) => counts[i]++);
    if (issues.length) rows.push({ ...c, issues, detail }); else ok++;
  }
  return { total: customers.length, ok, reachableValuePct: value > 0 ? (reachable / value) * 100 : 0, counts, rows };
}
