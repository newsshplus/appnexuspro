// A lista de carrinhos do Magento não traz grand_total: o valor sai da soma dos itens (sem frete nem desconto).
export function cartValue(q: any): number {
  const total = q?.grand_total;
  if (total != null && total !== "" && Number.isFinite(Number(total))) return Number(total);
  const items = Array.isArray(q?.items) ? q.items : [];
  return Math.round(items.reduce((s: number, i: any) => s + (Number(i?.price) || 0) * (Number(i?.qty) || 0), 0) * 100) / 100;
}

/** O Magento manda a data em UTC, sem dizer o fuso. */
export function magentoTime(v: unknown): number {
  const s = String(v ?? "").trim();
  return Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s.replace(" ", "T") + "Z" : s);
}

/** Igual ao que já está gravado, inclusive a data: não precisa regravar. */
export function sameCart(old: any, fresh: any): boolean {
  if (!old || old.total_value == null) return false;
  const a = magentoTime(old.updated_at), b = magentoTime(fresh.updated_at);
  return Math.abs(Number(old.total_value) - Number(fresh.total_value)) < 0.01 && Number(old.items_count) === Number(fresh.items_count) && (!Number.isFinite(b) || Math.abs(a - b) < 1000);
}

/** Quem é o dono do carrinho. A lista do Magento traz o cliente em `customer` e o visitante em `billing_address`. */
export function cartPerson(q: any): { id: string | null; email: string; name: string; phone: string } {
  const c = q?.customer || {}, b = q?.billing_address || {}, t = (v: unknown) => String(v ?? "").trim();
  const id = Number(c.id ?? q?.customer_id) || 0, list = Array.isArray(c.addresses) ? c.addresses : [];
  const home = list.find((a: any) => a?.default_billing || a?.default_shipping) || list[0] || {};
  const full = (x: any, p = "") => `${t(x?.[`${p}firstname`])} ${t(x?.[`${p}lastname`])}`.trim();
  return { id: id ? String(id) : null, email: t(c.email) || t(q?.customer_email) || t(b.email), name: full(c) || full(q, "customer_") || full(b), phone: t(home.telephone) || t(b.telephone) };
}
