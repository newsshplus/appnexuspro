import { byBudget, plainDetails, type PriceWish } from "./bot-care.ts";
import { applyEnvSecrets } from "./secrets.ts";

export type MagentoCatalogProduct = {
  sku: string;
  name: string;
  price: number | null;          // preço a prazo efetivo (promoção vigente, se houver; senão o preço normal)
  regularPrice: number | null;   // preço normal cadastrado no Magento
  specialPrice: number | null;   // preço promocional vigente (null se não há promoção válida hoje)
  specialTo: string | null;      // fim da promoção (YYYY-MM-DD), quando informado
  stockQty: number | null;
  inStock: boolean | null;
  details?: string;              // descrição cadastrada no Magento, em texto simples
};
export type MagentoCatalogSearch = { configured: boolean; available: boolean; products: MagentoCatalogProduct[]; error?: string };

const attr = (row: any, code: string): string => {
  const list = Array.isArray(row?.custom_attributes) ? row.custom_attributes : [];
  const hit = list.find((a: any) => a?.attribute_code === code);
  return hit?.value === undefined || hit?.value === null ? "" : String(hit.value);
};

/** Datas do Magento ("YYYY-MM-DD HH:MM:SS") no fuso de Brasília. */
const brDate = (value: string, endOfDay = false): number | null => {
  const v = value.trim();
  if (!v) return null;
  const day = v.slice(0, 10);
  const t = Date.parse(`${day}T${endOfDay ? "23:59:59" : "00:00:00"}-03:00`);
  return Number.isFinite(t) ? t : null;
};

/** Promoção (special_price) válida hoje: dentro de special_from_date/special_to_date e menor que o preço normal. */
export function activeSpecialPrice(row: any, regular: number | null, now = Date.now()): { price: number; to: string | null } | null {
  const special = Number(attr(row, "special_price"));
  if (!Number.isFinite(special) || special <= 0) return null;
  if (regular !== null && special >= regular) return null;
  const from = brDate(attr(row, "special_from_date"));
  const to = brDate(attr(row, "special_to_date"), true);
  if (from !== null && now < from) return null;
  if (to !== null && now > to) return null;
  const toRaw = attr(row, "special_to_date").slice(0, 10);
  return { price: special, to: toRaw || null };
}

export function isCatalogQuestion(message: string): boolean {
  const value = String(message || "").trim().toLowerCase();
  if (!value) return false;
  return /\b(tem|têm|possui|vende|vendem|procuro|preciso de|quero comprar|adiciona|adicionar|coloca|colocar|inclui|incluir|quanto custa|qual o preço|qual preço|preço|valor|estoque|stock|disponível|disponibilidade|sku|código do produto|modelo|produto|produtos)\b/i.test(value);
}

export function extractCatalogSearchTerm(message: string): string {
  let value = String(message || "").trim().replace(/[?!.,;:]+$/g, "");
  value = value.replace(/^(?:olá[, ]*)?(?:vocês|voces|vc)?\s*(?:têm|tem|possui|vendem|vende|procuro|preciso de|quero comprar|quero|busco|adiciona(?:r)?|coloca(?:r)?|inclui(?:r)?)(?:\s+(?:mais|no carrinho|ao carrinho))?\s+/i, "");
  value = value.replace(/^(?:qual(?: é| e)? o preço|qual preço|quanto custa|preço de|preço do|preço da|valor de|valor do|valor da)\s+/i, "");
  value = value.replace(/^(?:estoque|stock|disponibilidade)\s+(?:do|da|de)\s+/i, "");
  value = value.replace(/^\d{1,3}\s+(?:unidades?\s+de\s+|peças?\s+de\s+)?/i, "");
  value = value.replace(/\s+(?:ao|no) carrinho$/i, "");
  value = value.replace(/^(?:o|a|os|as|um|uma|do|da|dos|das)\s+/i, "");
  // Unidades escritas por extenso: "30 litros" -> "30L", "110 volts" -> "110V" (como aparecem nos nomes do catálogo).
  value = value.replace(/\b(\d+(?:[.,]\d+)?)\s*(?:litros?|lts?|lt|l)\b/gi, "$1L").replace(/\b(\d+)\s*(?:volts?|v)\b/gi, "$1V")
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:quilos?|kilos?|kgs?)\b/gi, "$1kg");
  return value.trim().slice(0, 100);
}

const SEARCH_STOP = new Set(["de", "da", "do", "das", "dos", "para", "com", "uma", "um", "que", "tem", "têm", "voces", "vocês", "vcs", "vc", "voce", "você", "qual", "quais", "valor", "preço", "preco", "vende", "vendem", "possui", "quanto", "custa", "sku", "produto", "produtos", "estoque", "stock", "disponivel", "disponível", "oi", "olá", "ola", "por", "favor", "mais", "gostaria", "queria", "quero", "preciso", "procuro", "busco", "saber", "sobre", "anuncio", "anúncio", "instagram", "facebook", "ele", "ela", "informações", "informacoes", "detalhes", "características", "caracteristicas", "seu", "sua", "vim", "vi", "gostarei", "gostaria", "queria", "item", "código", "codigo", "ref", "referência", "referencia"]);

const SYNONYMS: Record<string, string> = { troller: "carrinho", trolley: "carrinho", trole: "carrinho", troley: "carrinho", carrinhos: "carrinho" };

/** Raiz da palavra: tolera plural, gênero e erro de digitação no final (posicionados ~ posicionador). */
export function stemWord(w: string): string {
  const x = (SYNONYMS[w] ?? w).toLowerCase();
  return x.length >= 9 ? x.slice(0, 6) : x.length >= 7 ? x.slice(0, 4) : x.length >= 5 ? x.slice(0, 4) : x;
}

/** Palavras de busca: sem pontuação, sem palavras de pergunta e sem artigos. */
/** Código de produto (SKU/modelo): tem número, mas NÃO é uma medida como 30l, 110v, 500kg, 220v. */
export function isModelCode(token: string): boolean {
  const t = String(token || "").toLowerCase();
  if (!/\d/.test(t)) return false;
  return !/^\d+(?:[.,]\d+)?(?:l|lt|lts|v|w|kw|kg|g|mm|cm|m|hp|pol|a|ah|bar|psi|kva|rpm|mah|gb|tb)$/.test(t);
}

export function searchTokens(term: string): string[] {
  const all = String(term || "").toLowerCase().replace(/[?!.,;:"'()]/g, " ").split(/\s+/)
    .filter((w) => w.length >= 3 && !SEARCH_STOP.has(w));
  const isCode = (w: string) => /^\d{4,7}$/.test(w) || (isModelCode(w) && /[a-z]/.test(w) && /\d{2,}/.test(w));
  const codes = all.filter(isCode).slice(0, 3);
  if (!codes.length) return all.slice(0, 5);
  let room = 5 - codes.length;
  return all.filter((w) => (isCode(w) && codes.includes(w)) || (!isCode(w) && room-- > 0));
}

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "").replace(/\/rest$/i, "") + "/rest";
}

export async function searchMagentoCatalog(sb: any, query: string, wish?: PriceWish | null): Promise<MagentoCatalogSearch> {
  const { data, error } = await sb.from("system_settings").select("key, value")
    .in("key", ["magento_url", "magento_access_token", "magento_username", "magento_password"]);
  if (error) return { configured: false, available: false, products: [] };
  const cfg: Record<string, string> = {};
  (data || []).forEach((row: any) => { cfg[row.key] = String(row.value || ""); });
  applyEnvSecrets(cfg);
  if (!cfg.magento_url || (!cfg.magento_access_token && !(cfg.magento_username && cfg.magento_password))) {
    return { configured: false, available: false, products: [] };
  }
  try {
    const base = normalizeBaseUrl(cfg.magento_url);
    let token = cfg.magento_access_token;
    if (!token && cfg.magento_username && cfg.magento_password) {
      const auth = await fetch(`${base}/V1/integration/admin/token`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
        signal: AbortSignal.timeout(10000),
      });
      if (!auth.ok) return { configured: true, available: false, products: [], error: `login admin HTTP ${auth.status}` };
      token = String(await auth.json());
    }
    const term = extractCatalogSearchTerm(query);
    if (!term) return { configured: true, available: true, products: [] };
    const tokens = searchTokens(term);
    if (!tokens.length) return { configured: true, available: true, products: [] };
    const phrase = tokens.join(" ");

    let headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const FIELDS = "items[sku,name,price,status,type_id,custom_attributes],total_count";
    const likeGroups = (words: string[]) => {
      const p: Record<string, string> = { "searchCriteria[pageSize]": "5", "searchCriteria[currentPage]": "1", "fields": FIELDS };
      words.forEach((w, i) => {
        p[`searchCriteria[filterGroups][${i}][filters][0][field]`] = "name";
        p[`searchCriteria[filterGroups][${i}][filters][0][value]`] = `%${w}%`;
        p[`searchCriteria[filterGroups][${i}][filters][0][conditionType]`] = "like";
      });
      return p;
    };
    // 1) frase inteira em SKU/nome; 2) todas as palavras no nome (qualquer ordem); 3) sem a última palavra (erro de digitação).
    const attempts: Record<string, string>[] = [
      {
        "searchCriteria[pageSize]": "5", "searchCriteria[currentPage]": "1",
        "searchCriteria[filterGroups][0][filters][0][field]": "sku", "searchCriteria[filterGroups][0][filters][0][value]": phrase, "searchCriteria[filterGroups][0][filters][0][conditionType]": "eq",
        "searchCriteria[filterGroups][0][filters][1][field]": "sku", "searchCriteria[filterGroups][0][filters][1][value]": `%${phrase}%`, "searchCriteria[filterGroups][0][filters][1][conditionType]": "like",
        "searchCriteria[filterGroups][0][filters][2][field]": "name", "searchCriteria[filterGroups][0][filters][2][value]": `%${phrase}%`, "searchCriteria[filterGroups][0][filters][2][conditionType]": "like",
        "fields": FIELDS,
      },
    ];
    // Códigos (palavras com número, ex.: 01004) são procurados no SKU antes do nome.
    const codes = tokens.filter(isModelCode);
    if (codes.length) {
      const skuAttempt: Record<string, string> = { "searchCriteria[pageSize]": "5", "searchCriteria[currentPage]": "1", "fields": FIELDS };
      codes.slice(0, 3).forEach((c, i) => {
        skuAttempt[`searchCriteria[filterGroups][0][filters][${i * 2}][field]`] = "sku";
        skuAttempt[`searchCriteria[filterGroups][0][filters][${i * 2}][value]`] = c;
        skuAttempt[`searchCriteria[filterGroups][0][filters][${i * 2}][conditionType]`] = "eq";
        skuAttempt[`searchCriteria[filterGroups][0][filters][${i * 2 + 1}][field]`] = "sku";
        skuAttempt[`searchCriteria[filterGroups][0][filters][${i * 2 + 1}][value]`] = `%${c}%`;
        skuAttempt[`searchCriteria[filterGroups][0][filters][${i * 2 + 1}][conditionType]`] = "like";
        // O código do fabricante (ex.: LD-M01102) muitas vezes está só no nome do produto, não no SKU.
        const nameIdx = Math.min(codes.length, 3) * 2 + i;
        skuAttempt[`searchCriteria[filterGroups][0][filters][${nameIdx}][field]`] = "name";
        skuAttempt[`searchCriteria[filterGroups][0][filters][${nameIdx}][value]`] = `%${c}%`;
        skuAttempt[`searchCriteria[filterGroups][0][filters][${nameIdx}][conditionType]`] = "like";
      });
      attempts.unshift(skuAttempt);
    }
    if (tokens.length > 1) attempts.push(likeGroups(tokens.slice(0, 4)));
    if (tokens.length > 2) attempts.push(likeGroups(tokens.slice(0, -1).slice(0, 4)));
    // Raízes das palavras (plural/erro de digitação) e, por fim, qualquer uma das palavras (OR).
    const stems = [...new Set(tokens.filter((t) => !/\d/.test(t)).map(stemWord))].slice(0, 4);
    if (stems.length) {
      attempts.push(likeGroups(stems));
      const any: Record<string, string> = { "searchCriteria[pageSize]": "5", "searchCriteria[currentPage]": "1", "fields": FIELDS };
      stems.forEach((w, i) => {
        any[`searchCriteria[filterGroups][0][filters][${i}][field]`] = "name";
        any[`searchCriteria[filterGroups][0][filters][${i}][value]`] = `%${w}%`;
        any[`searchCriteria[filterGroups][0][filters][${i}][conditionType]`] = "like";
      });
      attempts.push(any);
    }

    let response: Response | null = null;
    let payload: any = null;
    let rows: any[] = [];
    for (const attempt of attempts) {
      if (wish) attempt["searchCriteria[pageSize]"] = "60"; // com faixa de preço, escolhe entre mais opções
      const url = `${base}/V1/products?${new URLSearchParams(attempt).toString()}`;
      response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
      if ((response.status === 401 || response.status === 403) && cfg.magento_username && cfg.magento_password) {
        // Token da integração sem permissão de catálogo: tenta o token de admin (usuário/senha), como as demais funções Magento.
        const auth = await fetch(`${base}/V1/integration/admin/token`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }),
          signal: AbortSignal.timeout(10000),
        });
        if (auth.ok) {
          headers = { Authorization: `Bearer ${String(await auth.json())}`, "Content-Type": "application/json" };
          response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
        }
      }
      if (!response.ok) break;
      payload = await response.json();
      rows = (Array.isArray(payload?.items) ? payload.items : []).filter((row: any) => row?.status === 1 || row?.status === "1");
      if (rows.length) break;
    }
    if (!response || !response.ok) return { configured: true, available: false, products: [], error: `catálogo HTTP ${response?.status ?? "?"}${response && (response.status === 401 || response.status === 403) ? " (token sem permissão; cadastre usuário e senha de admin do Magento)" : ""}` };
    let products: MagentoCatalogProduct[] = rows
      .slice(0, wish ? 60 : 5)
      .map((row: any) => {
        const regular = Number.isFinite(Number(row.price)) ? Number(row.price) : null;
        const promo = activeSpecialPrice(row, regular);
        return {
          sku: String(row.sku || ""), name: String(row.name || ""),
          price: promo ? promo.price : regular, regularPrice: regular,
          specialPrice: promo ? promo.price : null, specialTo: promo ? promo.to : null,
          stockQty: null, inStock: null, details: plainDetails(attr(row, "short_description"), attr(row, "description")),
        } as MagentoCatalogProduct;
      })
      .filter((row: MagentoCatalogProduct) => row.sku && row.name);
    if (wish) products = byBudget(products, tokens.find((t) => !/\d/.test(t)) || "", wish).items.slice(0, 10);
    const stockResults = await Promise.all(products.map(async (product) => {
      try {
        const stockResponse = await fetch(`${base}/V1/stockItems/${encodeURIComponent(product.sku)}`, {
          headers, signal: AbortSignal.timeout(5000),
        });
        if (!stockResponse.ok) return null;
        const stock = await stockResponse.json();
        const qty = Number(stock?.qty);
        if (!Number.isFinite(qty)) return null;
        return { sku: product.sku, qty, inStock: stock?.is_in_stock === true || stock?.is_in_stock === 1 };
      } catch { return null; }
    }));
    for (const stock of stockResults) {
      if (!stock) continue;
      const product = products.find((item) => item.sku === stock.sku);
      if (product) { product.stockQty = stock.qty; product.inStock = stock.inStock; }
    }
    if (wish) products = [...products.filter((p) => p.inStock !== false), ...products.filter((p) => p.inStock === false)].slice(0, 5);
    return { configured: true, available: true, products };
  } catch (error) {
    return { configured: true, available: false, products: [], error: error instanceof Error ? error.message.slice(0, 120) : "falha de rede" };
  }
}
