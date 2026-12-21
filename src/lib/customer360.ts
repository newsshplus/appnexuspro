/** Auxiliares da Ficha 360º do cliente (só leitura): identificar telefone/e-mail/nome e agrupar pedidos. */
export type SearchKind = "email" | "phone" | "name";

export const digitsOnly = (v: unknown) => String(v ?? "").replace(/\D/g, "");

export function detectKind(q: string): SearchKind {
  const t = q.trim();
  if (t.includes("@")) return "email";
  if (digitsOnly(t).length >= 8 && !/[a-z]/i.test(t)) return "phone";
  return "name";
}

/** Últimos 8 dígitos: ignora +55, DDD formatado e o 9º dígito extra. */
export const phoneTail = (v: unknown) => digitsOnly(v).slice(-8);

/** Padrão ILIKE que casa o telefone mesmo formatado ("(47) 99999-1234"): os dígitos em ordem, com qualquer coisa entre eles. */
export const phoneLikePattern = (v: unknown) => {
  const tail = phoneTail(v);
  return tail.length < 8 ? "" : "%" + tail.split("").join("%") + "%";
};

export const samePhone = (a: unknown, b: unknown) => {
  const x = phoneTail(a), y = phoneTail(b);
  return x.length === 8 && x === y;
};

export type OrderRow = { numero_pedido?: string | null; data_pedido?: string | null; status?: string | null; canal?: string | null; vendedora?: string | null; sku?: string | null; descricao?: string | null; quantidade?: number | null; __valor: number };
export type OrderGroup = { numero: string; data: string; status: string; canal: string; vendedora: string; valor: number; itens: number };

/** Agrupa linhas de sales_orders por pedido; o valor é a soma dos valores já calculados pela regra oficial (não recalcula nada). */
export function groupOrders(rows: OrderRow[]): OrderGroup[] {
  const m = new Map<string, OrderGroup>();
  for (const r of rows) {
    const k = String(r.numero_pedido || `${r.data_pedido}-${r.sku}`);
    const g = m.get(k) ?? { numero: String(r.numero_pedido || "—"), data: String(r.data_pedido || ""), status: String(r.status || "Faturada"), canal: String(r.canal || ""), vendedora: String(r.vendedora || ""), valor: 0, itens: 0 };
    g.valor += r.__valor || 0; g.itens += 1;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.data.localeCompare(a.data));
}
