// Registro de contato lido por todas as análises. Só códigos do cliente: nunca nome, e-mail ou telefone.
import { cleanPhone } from "./customer-keys.ts";
import { leadCode, readContact, type Contact } from "./recovery.ts";

export interface Known { name?: string; phone: string; email: string; key?: string }
export interface Touch extends Contact { codes: string[]; analysis: string; /** Hora exata do contato. */ at?: number }
export const codesOf = (p: Known): string[] => [...new Set([p.key, p.email?.trim().toLowerCase(), cleanPhone(p.phone)].filter((x): x is string => !!x).map(leadCode))];
export function readTouch(row: { details?: string | null; created_at: string; user_id?: string }): Touch | null {
  const c = readContact(row); if (!c) return null; const d = JSON.parse(row.details!);
  return { ...c, codes: [...new Set([c.code, ...(c.codes || [])])], analysis: String(d.a || d.s || ""), at: Date.parse(row.created_at) || undefined };
}
