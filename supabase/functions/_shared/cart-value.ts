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
