import { extractCatalogSearchTerm, isCatalogQuestion, searchMagentoCatalog, type MagentoCatalogProduct, type MagentoCatalogSearch } from "./whatsapp-magento-catalog.ts";

// Contexto de catálogo compartilhado pelo chatbot real (whatsapp-chatbot) e pelo simulador (whatsapp-chatbot-test),
// para que os dois enxerguem exatamente os mesmos dados:
// - Magento (tempo real): preço, estoque e disponibilidade (fonte da verdade).
// - Feed XML (tabela google_feed_products, sincronizada por fetch-google-feed): descrição, marca, categoria, GTIN e link.

export type FeedProduct = {
  product_id: string; title: string; brand: string | null; description: string | null;
  product_type: string | null; gtin: string | null; link: string | null; availability: string | null;
};

const FEED_COLUMNS = "product_id, title, brand, description, product_type, gtin, link, availability";

const cleanTerm = (value: string) => value.replace(/[%,()*\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

/** Busca no feed: primeiro pelos SKUs confirmados no Magento, depois por termo (título, SKU, marca, GTIN). */
export async function searchFeedProducts(sb: any, skus: string[], message: string): Promise<FeedProduct[]> {
  try {
    const wanted = [...new Set(skus.filter(Boolean))].slice(0, 5);
    if (wanted.length) {
      const { data } = await sb.from("google_feed_products").select(FEED_COLUMNS).in("product_id", wanted).limit(5);
      if (data?.length) return data as FeedProduct[];
    }
    const term = cleanTerm(extractCatalogSearchTerm(message));
    if (!term) return [];
    const { data } = await sb.from("google_feed_products").select(FEED_COLUMNS)
      .or(`title.ilike.%${term}%,product_id.ilike.%${term}%,brand.ilike.%${term}%,gtin.eq.${term}`)
      .limit(5);
    return (data || []) as FeedProduct[];
  } catch (error) {
    console.error("[catalog-context] falha ao ler google_feed_products:", error);
    return [];
  }
}

const money = (n: number | null) => (n === null ? "não informado" : `${n}`);

export function formatMagentoContext(products: MagentoCatalogProduct[]): string {
  return products.map((p) => `SKU: ${p.sku} | Produto: ${p.name} | Preço Magento (valor a prazo, R$): ${money(p.price)} | Stock confirmado: ${p.stockQty === null ? "não consultado" : p.stockQty} | Disponibilidade: ${p.inStock === null ? "não confirmada" : p.inStock ? "em stock" : "sem stock"}`).join("\n");
}

export function formatFeedContext(feed: FeedProduct[]): string {
  return feed.map((f) => `SKU: ${f.product_id} | Título: ${f.title} | Marca: ${f.brand || "não informada"} | Categoria: ${f.product_type || "não informada"} | GTIN: ${f.gtin || "não informado"} | Descrição: ${(f.description || "não informada").replace(/\s+/g, " ").slice(0, 600)} | Link: ${f.link || "não informado"}`).join("\n");
}

export type CatalogContext = {
  asked: boolean;
  magento: MagentoCatalogSearch;
  feed: FeedProduct[];
  context: string;
};

/** Monta o contexto (Magento + feed) para uma mensagem. Somente leitura. */
export async function buildCatalogContext(sb: any, message: string): Promise<CatalogContext> {
  const empty: MagentoCatalogSearch = { configured: false, available: false, products: [] };
  if (!isCatalogQuestion(message)) return { asked: false, magento: empty, feed: [], context: "" };
  const magento = await searchMagentoCatalog(sb, message);
  const feed = await searchFeedProducts(sb, magento.products.map((p) => p.sku), message);
  const parts: string[] = [];
  if (magento.products.length) parts.push(`DADOS DO MAGENTO (tempo real: preço, stock, disponibilidade):\n${formatMagentoContext(magento.products)}`);
  if (feed.length) parts.push(`DADOS DO FEED XML (descrição, marca, categoria, GTIN, link; NÃO use preço nem stock do feed):\n${formatFeedContext(feed)}`);
  return { asked: true, magento, feed, context: parts.join("\n\n") };
}
