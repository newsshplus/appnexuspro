// A planilha de vendas não traz e-mail nem telefone. O contato vem do pedido do Magento ligado à venda (requisicao_parceiro).
import { cleanPhone } from "./customer-keys.ts";
import { magentoPlatformOf } from "./magento-platform.ts";

export interface ContactRow { email: string; phone: string; name: string; ref?: string; client?: string; city?: string; state?: string }
export interface MagentoContact { increment_id: string; customer_email?: string | null; customer_phone?: string | null; ship_phone?: string | null; shipping_method?: string | null; payment_method?: string | null; source_platform?: string | null }
export const CONTACT_COLUMNS = "id,increment_id,customer_email,customer_phone,ship_phone,payment_method,shipping_method,source_platform";

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
/** A planilha costuma perder aspas e zeros à esquerda do número do pedido. */
export const refOf = (s: unknown) => norm(s).replace(/["'#\s]/g, "").replace(/^0+/, "").replace(/\.0$/, "");

/** Preenche o que falta, sem trocar contato que já veio na venda. Devolve as mesmas linhas. */
export function fillContacts<T extends ContactRow>(rows: T[], orders: MagentoContact[]): T[] {
  const byRef = new Map<string, { email: string; phone: string } | null>();
  for (const o of orders) {
    if (magentoPlatformOf(o) !== "Site") continue; // contato de marketplace é da plataforma
    const k = refOf(o.increment_id), c = { email: norm(o.customer_email), phone: cleanPhone(o.customer_phone) || cleanPhone(o.ship_phone) };
    if (!k || (!c.email && !c.phone)) continue;
    const had = byRef.get(k);
    byRef.set(k, had === undefined || (had && had.email === c.email) ? c : null); // número repetido com clientes diferentes não serve
  }
  for (const r of rows) {
    const c = r.ref ? byRef.get(refOf(r.ref)) : undefined;
    if (c && !r.email && !r.phone) { r.email = c.email; r.phone = c.phone; }
  }
  // Venda feita fora do site para quem também comprou no site: mesmo nome completo, mesma cidade e um único contato conhecido.
  const who = (r: T) => { const n = norm(r.name || r.client), place = norm(`${r.city || ""}/${r.state || ""}`); return n.includes(" ") && place.length > 1 ? `${n}|${place}` : ""; };
  const known = new Map<string, { email: string; phone: string } | null>();
  for (const r of rows) {
    const k = r.email || r.phone ? who(r) : ""; if (!k) continue;
    const had = known.get(k);
    if (had === undefined) known.set(k, { email: r.email, phone: r.phone });
    else if (had && (had.email || had.phone) !== (r.email || r.phone)) known.set(k, null);
  }
  for (const r of rows) if (!r.email && !r.phone) { const c = known.get(who(r)); if (c) { r.email = c.email; r.phone = c.phone; } }
  return rows;
}
/** Quanto das vendas tem como falar com o cliente. */
export const contactShare = (rows: { email: string; phone: string }[]): number => rows.length ? (rows.filter((r) => r.email || cleanPhone(r.phone)).length / rows.length) * 100 : 0;
