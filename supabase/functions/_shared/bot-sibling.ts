import { pickForTerm } from "./bot-quote.ts";
import { productVoltage } from "./bot-price.ts";
import { withoutVoltage } from "./bot-close.ts";
import { searchMagentoCatalog, type MagentoCatalogProduct } from "./whatsapp-magento-catalog.ts";

/** O mesmo produto em outra voltagem (ou bivolt), conferido no Magento. null = não localizado com segurança. */
export async function siblingInVoltage(sb: any, sku: string, volt: string, quantity: number): Promise<MagentoCatalogProduct | null> {
  const base = (await searchMagentoCatalog(sb, sku)).products.find((p) => p.sku === sku), now = base ? productVoltage(base.name) : "";
  if (!base || !now || now === volt) return null;
  const name = withoutVoltage(base.name), names = volt === "110" ? ["127V", "110V"] : [`${volt}V`];
  const lists = await Promise.all([...names.map((v) => `${name} ${v}`), name].map((q) => searchMagentoCatalog(sb, q)));
  const seen = new Set<string>([sku]), all = lists.flatMap((l) => l.products).filter((p) => !seen.has(p.sku) && seen.add(p.sku));
  const hit = pickForTerm(all.filter((p) => productVoltage(p.name) === volt || (volt !== "380" && /\bbi\s*-?\s*volt/i.test(p.name))), name, quantity)?.product;
  return hit?.price && hit.inStock === true && Number(hit.stockQty) >= quantity ? hit : null;
}
/** Endereço do produto no site. */
export async function productUrl(sb: any, sku: string): Promise<string | null> {
  if (!sku) return null;
  const { data } = await sb.from("google_feed_products").select("link").eq("product_id", sku).limit(1).maybeSingle();
  return data?.link || null;
}
