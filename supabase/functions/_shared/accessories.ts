// Complementos do produto: os "relacionados" e "venda cruzada" cadastrados no Magento, só os que estão em estoque.
import { magentoApi } from "./magento-orders.ts";
import { searchMagentoCatalog, type MagentoCatalogProduct } from "./whatsapp-magento-catalog.ts";

export async function accessoriesFor(sb: any, sku: string, exclude: string[]): Promise<MagentoCatalogProduct[]> {
  try {
    const api = await magentoApi(sb);
    const lists = await Promise.all(["crosssell", "related"].map(async (type) => {
      const r = await api.call(`/V1/products/${encodeURIComponent(sku)}/links/${type}`, { timeoutMs: 5000 });
      if (!r.ok) { await r.text(); return []; }
      return ((await r.json()) || []).map((l: any) => String(l.linked_product_sku || ""));
    }));
    const skus = [...new Set(lists.flat())].filter((s) => s && s !== sku && !exclude.includes(s)).slice(0, 4);
    const found = await Promise.all(skus.map(async (s) => (await searchMagentoCatalog(sb, s)).products.find((p) => p.sku === s)));
    return found.filter((p): p is MagentoCatalogProduct => !!p && p.inStock === true && !!p.price).slice(0, 2);
  } catch (e) { console.error("[accessories]", e); return []; }
}
export const accessoriesText = (list: { sku: string; name: string; price: number | null }[]) => list.length
  ? `Combina com ele:\n${list.map((p) => `• ${p.name} (SKU ${p.sku}): ${Number(p.price).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`).join("\n")}\n\n` : "";
