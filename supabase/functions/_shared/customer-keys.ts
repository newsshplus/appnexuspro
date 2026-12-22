// Quem é o mesmo cliente: usado pelas telas de vendas e pelo aviso diário ao vendedor.
/** Celular/fixo brasileiro só com DDD + número (10 ou 11 dígitos). Vazio se não servir para contato. */
export function cleanPhone(raw: unknown): string {
  let d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return "";
  if (/^(\d)\1+$/.test(d.slice(2)) || Number(d.slice(0, 2)) < 11) return "";
  if (d.length === 11 && d[2] !== "9") return "";
  return d;
}

const normName = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

/** Acima disto, o contato é da loja, do vendedor ou de um intermediário: não identifica o cliente. */
export const SHARED_NAMES = 3;

/** Mesma pessoa com e sem e-mail no pedido vira um só cliente, desde que o telefone aponte para um único e-mail. */
export function withCustomerKeys<T extends { key: string; name: string; phone: string; email: string }>(rows: T[]): T[] {
  const names = new Map<string, Set<string>>(), add = (k: string, n: string) => { if (k && n) (names.get(k) ?? names.set(k, new Set()).get(k)!).add(n); };
  for (const r of rows) { const n = normName(r.name); add(r.email, n); add(cleanPhone(r.phone), n); }
  // Casal ou pessoa e empresa podem dividir contato (2 primeiros nomes); mais que isso são clientes diferentes.
  const own = (k: string) => { const l = [...(names.get(k) ?? [])]; return l.length <= SHARED_NAMES && new Set(l.map((n) => n.split(" ")[0])).size <= 2; };
  const emails = new Map<string, Set<string>>();
  for (const r of rows) {
    const p = cleanPhone(r.phone);
    if (p && r.email && own(p) && own(r.email)) (emails.get(p) ?? emails.set(p, new Set()).get(p)!).add(r.email);
  }
  return rows.map((r) => {
    const p = cleanPhone(r.phone);
    const known = p ? emails.get(p) : undefined, n = normName(r.name);
    const email = r.email && (own(r.email) || !n) ? r.email : known?.size === 1 ? [...known][0] : "";
    return { ...r, key: email || (p && (own(p) || !n) ? p : "") || n || r.email };
  }).filter((r) => r.key);
}
