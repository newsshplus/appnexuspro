// Dono do carrinho: quem já vende para o cliente. Sem vendedor conhecido, o carrinho é sorteado entre a equipe.
import { drawSeller } from "./draw.ts";
import { awayNow } from "./rotation.ts";
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

export interface CartOwners { sellers: { user_id: string; name: string }[]; load: Map<string, number>; /** Quem pode ser sorteado hoje: sem quem está ausente. */ pool: string[] }
export async function loadCartOwners(sb: any, now = Date.now()): Promise<CartOwners> {
  const [{ data: roles }, { data: links }, { data: recent }, away] = await Promise.all([
    sb.from("user_roles").select("user_id").eq("role", "user"),
    sb.from("seller_assignments").select("user_id,seller_name"),
    sb.from("abandoned_carts").select("assigned_seller_id").not("assigned_seller_id", "is", null).gte("updated_at", new Date(now - 30 * 86_400_000).toISOString()).limit(5000),
    awayNow(sb, now),
  ]);
  const ids = [...new Set((roles || []).map((r: any) => String(r.user_id)))] as string[];
  const linked = (links || []).filter((l: any) => ids.includes(String(l.user_id)) && norm(l.seller_name)).map((l: any) => ({ user_id: String(l.user_id), name: norm(l.seller_name) }));
  const sellers = linked.length ? linked : ids.map((user_id) => ({ user_id, name: "" }));
  const load = new Map<string, number>(sellers.map((s: any) => [s.user_id, 0]));
  for (const c of recent || []) if (load.has(String(c.assigned_seller_id))) load.set(String(c.assigned_seller_id), load.get(String(c.assigned_seller_id))! + 1);
  return { sellers, load, pool: ([...new Set(sellers.map((s: any) => String(s.user_id)))] as string[]).filter((id) => !away.has(id)) };
}

/** A venda da planilha não tem e-mail: o caminho é e-mail → pedido do Magento → venda → vendedor. */
export async function knownOwner(sb: any, o: CartOwners, email: string): Promise<string | undefined> {
  let found: string | undefined;
  const e = String(email || "").trim().toLowerCase();
  if (e && o.sellers.some((s) => s.name)) {
    const { data: orders } = await sb.from("magento_orders").select("increment_id").ilike("customer_email", e.replace(/[\\%_]/g, "\\$&")).order("order_date", { ascending: false }).limit(10);
    const refs = [...new Set((orders || []).flatMap((x: any) => { const id = String(x.increment_id || "").trim(); return [id, id.replace(/^0+/, "")]; }).filter(Boolean))];
    if (refs.length) {
      const { data: sales } = await sb.from("sales_orders").select("vendedora").in("requisicao_parceiro", refs).order("data_pedido", { ascending: false }).limit(10);
      for (const s of sales || []) if ((found = o.sellers.find((x) => x.name && x.name === norm(s.vendedora))?.user_id)) break;
    }
  }
  return found;
}
export async function pickOwner(sb: any, o: CartOwners, email: string): Promise<{ id: string; drawn: boolean } | null> {
  if (!o.sellers.length) return null;
  const known = await knownOwner(sb, o, email), id = known || drawSeller(o.pool); if (!id) return null;
  o.load.set(id, (o.load.get(id) || 0) + 1);
  return { id, drawn: !known };
}
export const ownerForCart = async (sb: any, o: CartOwners, email: string): Promise<string | null> => (await pickOwner(sb, o, email))?.id ?? null;

/** Carrinho aberto que ficou sem ninguém (gravado antes de haver vendedor cadastrado, por exemplo) recebe um dono. */
export async function assignLoose(sb: any, o: CartOwners, now = Date.now()): Promise<{ cart: string; user: string; value: number }[]> {
  if (!o.sellers.length) return [];
  const { data, error } = await sb.from("abandoned_carts").select("id,customer_email,total_value").eq("source_type", "quote").is("assigned_seller_id", null).is("recovered_at", null).gte("updated_at", new Date(now - 30 * 86_400_000).toISOString()).limit(40);
  if (error) throw error;
  const drawn: { cart: string; user: string; value: number }[] = [];
  for (const c of data || []) { const w = await pickOwner(sb, o, c.customer_email || ""); if (!w) continue; const r = await sb.from("abandoned_carts").update({ assigned_seller_id: w.id }).eq("id", c.id).is("assigned_seller_id", null).select("id"); if (r.error) throw r.error; if (w.drawn && r.data?.length) drawn.push({ cart: c.id, user: w.id, value: Number(c.total_value) || 0 }); }
  return drawn;
}
