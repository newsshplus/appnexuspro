import { adReferralProduct, adReferralQueries } from "./whatsapp-chatbot.ts";
import { priceWish, wishNote } from "./bot-care.ts";
import { searchableText } from "./chatbot-flow.ts";
import { isModelCode, extractCatalogSearchTerm, isCatalogQuestion, searchMagentoCatalog, searchTokens, stemWord, type MagentoCatalogProduct, type MagentoCatalogSearch } from "./whatsapp-magento-catalog.ts";

// Contexto de catálogo compartilhado pelo chatbot real (whatsapp-chatbot) e pelo simulador (whatsapp-chatbot-test),
// para que os dois enxerguem exatamente os mesmos dados:
// - Magento (tempo real): preço, estoque e disponibilidade (fonte da verdade).
// - Feed XML (tabela google_feed_products, sincronizada por fetch-google-feed): descrição, marca, categoria, GTIN e link.

export type FeedProduct = {
  product_id: string; title: string; brand: string | null; description: string | null;
  product_type: string | null; gtin: string | null; link: string | null; availability: string | null; image_link?: string | null;
};

const FEED_COLUMNS = "product_id, title, brand, description, product_type, gtin, link, availability, image_link";

const cleanTerm = (value: string) => value.replace(/[%,()*\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

const STOP = new Set(["de", "da", "do", "das", "dos", "para", "com", "uma", "um", "que", "tem", "voces", "vocês", "vcs", "vc", "qual", "quais", "valor", "preco", "preço", "vende", "vendem", "possui", "voce", "você"]);

/** Regex que casa com ou sem acento (hidraulico = hidráulico), mantendo as demais letras exatas. */
const ACCENT_CLASS: Record<string, string> = { a: "[aàáâãä]", e: "[eèéêë]", i: "[iìíîï]", o: "[oòóôõö]", u: "[uùúûü]", c: "[cç]" };
const accentRegex = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "").split("").map((ch) => ACCENT_CLASS[ch] ?? ch).join("");

/** Raiz da palavra (tolera erro de digitação no final: "churrasqueria" -> "churra"). */
const stem = (w: string) => stemWord(w);

const wordsOf = (term: string) => term.toLowerCase().split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)).slice(0, 5);

/** Busca no feed: pelos SKUs do Magento; depois por palavras do título (todas); depois pela melhor combinação parcial. */
export async function searchFeedProducts(sb: any, skus: string[], message: string): Promise<FeedProduct[]> {
  try {
    const wanted = [...new Set(skus.filter(Boolean))].slice(0, 5);
    if (wanted.length) {
      const { data } = await sb.from("google_feed_products").select(FEED_COLUMNS).in("product_id", wanted).limit(5);
      if (data?.length) return data as FeedProduct[];
    }
    const term = cleanTerm(extractCatalogSearchTerm(message));
    if (!term) return [];
    const words = wordsOf(term);
    if (words.length) {
      let q = sb.from("google_feed_products").select(FEED_COLUMNS);
      for (const w of words) q = q.filter("title", "imatch", accentRegex(stem(w)));
      const { data } = await q.limit(5);
      if (data?.length) return data as FeedProduct[];
      if (words.length > 1) {
        // Nenhum título tem todas as palavras: junta resultados por palavra e ordena por quantas casaram.
        const score = new Map<string, { row: FeedProduct; n: number }>();
        for (const w of words) {
          const { data: part } = await sb.from("google_feed_products").select(FEED_COLUMNS).filter("title", "imatch", accentRegex(stem(w))).limit(25);
          for (const row of (part || []) as FeedProduct[]) {
            const cur = score.get(row.product_id);
            if (cur) cur.n += 1; else score.set(row.product_id, { row, n: 1 });
          }
        }
        const ranked = [...score.values()].sort((x, y) => y.n - x.n).slice(0, 5);
        if (ranked.length && ranked[0].n >= Math.max(1, Math.ceil(words.length / 2))) return ranked.map((r) => r.row);
      }
    }
    const { data } = await sb.from("google_feed_products").select(FEED_COLUMNS)
      .or(`title.ilike.%${term}%,product_id.ilike.%${term}%,brand.ilike.%${term}%,gtin.eq.${term}`)
      .limit(5);
    return (data || []) as FeedProduct[];
  } catch (error) {
    console.error("[catalog-context] falha ao ler google_feed_products:", error);
    return [];
  }
}

/** SKU do produto da loja que está no link; "" quando o link não é da loja ou não está no feed. */
export async function skuFromLink(sb: any, slug: string, host: string): Promise<string> {
  try {
    const { data } = await sb.from("google_feed_products").select("product_id, link").ilike("link", `%${slug.replace(/[%_\\]/g, "\\$&")}%`).limit(20);
    const same = (data || []).filter((r: any) => {
      try { const u = new URL(r.link); return u.hostname.replace(/^www\./, "").toLowerCase() === host && decodeURIComponent(u.pathname).replace(/\.html?$/i, "").split("/").includes(slug); } catch { return false; }
    });
    return new Set(same.map((r: any) => r.product_id)).size === 1 ? String(same[0].product_id) : "";
  } catch (e) { console.error("[catalog-context] link:", e); return ""; }
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Preços já calculados no servidor (o modelo só repete): a prazo = preço efetivo do Magento; à vista = a prazo - 10%; parcela = a prazo / 10. */
export function priceLines(p: MagentoCatalogProduct): string {
  if (p.price === null || p.price <= 0) return "Preço: não informado";
  const prazo = round2(p.price);
  const avista = round2(prazo * 0.9);
  const parcela = round2(prazo / 10);
  const promo = p.specialPrice !== null && p.regularPrice !== null
    ? `Preço normal: ${brl(p.regularPrice)} (riscado) | PROMOÇÃO VIGENTE${p.specialTo ? ` até ${p.specialTo.split("-").reverse().join("/")}` : ""} | `
    : "";
  return `${promo}PREÇO A PRAZO (cartão, até 10x): ${brl(prazo)} (10x de ${brl(parcela)}) | PREÇO À VISTA (Pix/boleto, 10% de desconto): ${brl(avista)}`;
}

/** Rótulo de estoque para o modelo: nunca expõe a quantidade real. */
export function stockLabel(p: MagentoCatalogProduct): string {
  if (p.inStock === false || (p.stockQty !== null && p.stockQty <= 0)) return "SEM ESTOQUE";
  if (p.inStock === null && p.stockQty === null) return "não confirmada (não afirme estoque)";
  if (p.stockQty === null) return "EM ESTOQUE";
  if (p.stockQty <= 5) return "POUCAS UNIDADES";
  if (p.stockQty > 30) return "GRANDES QUANTIDADES (quantidade suficiente)";
  return "EM ESTOQUE";
}

export function formatMagentoContext(products: MagentoCatalogProduct[]): string {
  return products.map((p) => `SKU: ${p.sku} | Produto: ${p.name} | ${priceLines(p)} | Situação de estoque: ${stockLabel(p)}`).join("\n");
}

/** Descrição do Magento: completa quando a conversa é sobre um ou dois produtos, resumida quando são vários. */
export function formatDetails(products: MagentoCatalogProduct[]): string {
  const size = products.length === 1 ? 3000 : products.length === 2 ? 1500 : 450;
  return products.filter((p) => p.details).map((p) => `SKU ${p.sku}: ${p.details!.slice(0, size)}`).join("\n---\n");
}

export function formatFeedContext(feed: FeedProduct[]): string {
  return feed.map((f) => `SKU: ${f.product_id} | Título: ${f.title} | Marca: ${f.brand || "não informada"} | Categoria: ${f.product_type || "não informada"} | GTIN: ${f.gtin || "não informado"} | Descrição: ${(f.description || "não informada").replace(/\s+/g, " ").slice(0, 600)} | Link: ${f.link || "não informado"}`).join("\n");
}

const NON_PRODUCT = /\b(pedido|rastreio|rastrear|entrega|prazo|frete|nota fiscal|pagamento|pagar|troca|trocar|devolu\w*|garantia|reclama\w*|cancel\w*|atendente|humano|pessoa|falar|obrigad\w*|bom dia|boa tarde|boa noite|tudo bem|tchau|valeu|ola|oi|beleza|certo|entendi)\b/;

/** Mensagem curta que parece nome de produto ("Moto elétrica", "estante de aço"), sem verbo de compra. */
export function isLooseProductMessage(message: string): boolean {
  const value = String(message || "").trim();
  if (!value || value.length > 80) return false;
  const plain = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (NON_PRODUCT.test(plain)) return false;
  // E-mail, CEP, telefone, confirmações e quantidades não são nomes de produto (evita "não localizei o produto" ao informar o e-mail).
  if (/@/.test(plain) || /\b\d{5}-?\d{3}\b/.test(plain) || /^[\d\s().+-]{8,}$/.test(plain)) return false;
  if (/^(sim|nao|ok|okay|pode|claro|isso|isso mesmo|certo|perfeito|combinado|quero|1|2|3|\d+)\b/.test(plain) && plain.split(/\s+/).length <= 5) return false;
  return wordsOf(plain).some((w) => w.length >= 4);
}

/** Códigos de produto citados em frases livres ("sobre o produto 00486", "vi seu anúncio … 203623"). */
export function codeQueries(text: string): string[] {
  const t = String(text || "");
  const ctx = /\b(produto|an[úu]ncio|sku|c[óo]digo|item|ref|instagram|facebook|site)\b/i.test(t) || /^\s*\d{4,7}\s*$/.test(t);
  if (!ctx) return [];
  const out: string[] = [];
  for (const m of t.matchAll(/(?<![\d@.\-/])(\d{4,7})(?![\d@.\-/])/g)) out.push(m[1]);
  for (const m of t.matchAll(/\b[A-Za-z]{1,4}-?[A-Za-z]?\d{3,}[A-Za-z0-9-]*\b/g)) if (isModelCode(m[0])) out.push(m[0]);
  return [...new Set(out)].slice(0, 2);
}

export type CatalogContext = {
  asked: boolean;
  magento: MagentoCatalogSearch;
  feed: FeedProduct[];
  context: string;
};

/** Termo de busca sem dados pessoais (e-mail, telefone, CPF/CNPJ). Vazio se não sobrar um produto. */
export function missTerm(raw: string): string {
  const clean = String(raw || "").replace(/\S+@\S+/g, " ").replace(/https?:\/\/\S+/gi, " ").replace(/\+?\d[\d\s()./-]{7,}\d/g, " ");
  return searchTokens(extractCatalogSearchTerm(clean)).join(" ").slice(0, 80);
}

async function logSearchMiss(sb: any, raw: string, source: "whatsapp" | "site"): Promise<void> {
  const term = missTerm(raw);
  if (term.length < 3) return;
  try { await sb.from("catalog_search_misses").insert({ term, source }); } catch (_) { /* registro opcional: nunca trava o atendimento */ }
}

/** Monta o contexto (Magento + feed) para uma mensagem. Somente leitura. */
export async function buildCatalogContext(sb: any, rawMessage: string, rawHistory: string[] = [], image?: { description: string; queries: string[]; fromAd?: boolean } | null, source?: "whatsapp" | "site"): Promise<CatalogContext> {
  // Mensagem de anúncio (Click to WhatsApp): pesquisa pelo nome/código da descrição do anúncio.
  rawHistory = rawHistory.map(searchableText);
  const adProduct = adReferralProduct(rawMessage);
  const budget = adProduct ? null : priceWish(rawMessage), wish = budget?.wish ?? null;
  const message = adProduct ? `quanto custa ${adProduct}` : budget ? budget.text : rawMessage;
  const history = rawHistory.map((m) => { const ad = adReferralProduct(m); return ad ? `quanto custa ${ad}` : m; });
  const empty: MagentoCatalogSearch = { configured: false, available: false, products: [] };
  // Foto (do cliente ou do anúncio) com produto reconhecido é sempre um pedido de produto, mesmo sem texto.
  const intent = isCatalogQuestion(message) || !!budget || !!image?.queries.length;
  const loose = !intent && isLooseProductMessage(message);
  if (!intent && !loose) return { asked: false, magento: empty, feed: [], context: "" };

  // Conversa que começou por um anúncio: perguntas sobre "este produto" continuam sobre o produto do anúncio.
  const adSource = adProduct ? rawMessage : [...rawHistory].reverse().find((m) => adReferralProduct(m) || codeQueries(m).length) || "";
  const srcCodes = adSource && !adReferralProduct(adSource) ? codeQueries(adSource) : [];
  const adPrev = adProduct ? "" : (adSource ? (adReferralProduct(adSource) || srcCodes[0] || "") : "");
  const adQueries = adSource ? (srcCodes.length ? srcCodes : adReferralQueries(adSource)) : [];
  const hasCode = /\b[A-Za-z]{1,4}-?[A-Za-z]?\d{3,}\b/.test(message);
  const pronounRef = /\b(este|esse|desse|deste|ele|ela|dele|dela|produto|prodtuo|item|isso|dessa|desta)\b/i.test(message);
  const shortLoose = !isCatalogQuestion(message) && message.trim().split(/\s+/).length <= 8;
  // Referência por pronome usa o produto da conversa; mensagem curta só o usa se a busca pela própria mensagem não achar nada.
  const refersToAd = !!adPrev && !hasCode && pronounRef;
  const maybeAd = !!adPrev && !hasCode && !pronounRef && shortLoose;
  const searchBest = async (queries: string[]) => {
    let last = await searchMagentoCatalog(sb, queries[0], wish);
    for (const q of queries.slice(1)) { if (last.products.length || !last.configured || !last.available) break; last = await searchMagentoCatalog(sb, q, wish); }
    return last;
  };
  const hasImage = !!(image && image.queries.length);
  let magento = hasImage ? { configured: true, available: true, products: [] } as MagentoCatalogSearch
    : (adProduct || refersToAd) && adQueries.length ? await searchBest(adQueries) : await searchMagentoCatalog(sb, message, wish);
  let usedAd = !hasImage && !!((adProduct || refersToAd) && adQueries.length);
  if (!usedAd && maybeAd && adQueries.length && magento.configured && magento.available && magento.products.length === 0) { magento = await searchBest(adQueries); usedAd = true; }
  // Mensagem curta de continuação ("e que aceita 800 kg?"): inclui também o produto da conversa anterior.
  const shortFollowUp = String(message).trim().split(/\s+/).length <= 8;
  const prev = [...history].reverse().find((m) => m && m.trim() !== message.trim() && (isCatalogQuestion(m) || isLooseProductMessage(m)));
  if (!hasImage && shortFollowUp && prev && magento.configured && magento.available) {
    const before = adQueries.length && prev.startsWith("quanto custa ") && adSource && prev === `quanto custa ${adReferralProduct(adSource)}` ? await searchBest(adQueries) : await searchMagentoCatalog(sb, priceWish(prev)?.text || prev, wish);
    const seen = new Set<string>();
    const merged = [...before.products, ...magento.products].filter((p) => !seen.has(p.sku) && seen.add(p.sku));
    if (merged.length) magento = { ...magento, products: merged.slice(0, 6) };
  }
  const codes = searchTokens(extractCatalogSearchTerm(usedAd ? adQueries[0] : message)).filter(isModelCode);
  let feed = await searchFeedProducts(sb, [...magento.products.map((p) => p.sku), ...codes], usedAd ? adQueries[adQueries.length - 1] : hasImage ? image!.queries[0] : message);
  if (magento.configured && magento.available && magento.products.length === 0 && feed.length) {
    // O Magento não achou pelo texto: tenta pelos SKUs que o feed encontrou (nome com acento, termo diferente, etc.).
    const seen = new Set<string>();
    const found: MagentoCatalogProduct[] = [];
    for (const f of feed.slice(0, 3)) {
      const r = await searchMagentoCatalog(sb, f.product_id);
      for (const p of r.products) if (!seen.has(p.sku)) { seen.add(p.sku); found.push(p); }
    }
    if (found.length) { magento = { ...magento, products: found.slice(0, 5) }; feed = await searchFeedProducts(sb, found.map((p) => p.sku), message); }
  }
  if (image && magento.configured && magento.available) {
    // Foto enviada pelo cliente: procura pelos termos que a visão identificou e junta aos produtos já encontrados.
    // Só os resultados da foto: a frase do cliente ("tem este produto? qual o valor") é genérica e traz itens sem relação.
    const seen = new Set<string>();
    const merged: typeof magento.products = [];
    for (const q of image.queries.slice(0, 4)) {
      const r = await searchMagentoCatalog(sb, q);
      for (const p of r.products) if (!seen.has(p.sku)) { seen.add(p.sku); merged.push(p); }
      if (merged.length >= 6) break;
    }
    if (merged.length) magento = { ...magento, products: merged.slice(0, 6) };
    else if (image.queries.length) magento = { ...magento, products: [] };
  }
  const parts: string[] = [];
  if (image?.fromAd) parts.push(`O CLIENTE VEIO DE UM ANÚNCIO. Produto do anúncio: ${image.description}. Ignora qualquer aviso de "produto não identificado": responde sobre este produto usando os dados abaixo e confirma com o cliente se é ele.`);
  else if (image?.description) parts.push(`O CLIENTE ENVIOU UMA FOTO. O que a visão identificou: ${image.description}.\n${magento.products.length ? "Os produtos abaixo são os MAIS PARECIDOS encontrados no catálogo: apresenta o(s) mais próximo(s) e pergunta se era isso que ele procurava. ATENÇÃO: se NENHUM deles for realmente do mesmo tipo de produto da foto (ex.: a foto é uma empilhadeira e o resultado é um carrinho de plataforma), NÃO os apresentes como iguais: diz que não encontrou igual e pergunta detalhes (capacidade de carga, altura de elevação, uso)." : "Não achei nada parecido no catálogo: descreve o que parece ser e pergunta detalhes (capacidade/peso suportado, medidas, voltagem, uso) para procurar algo próximo."}`);
  if (wish && magento.products.length) parts.push(wishNote(wish, magento.products));
  if (magento.products.length) parts.push(`DADOS DO MAGENTO (tempo real: preço, stock, disponibilidade):\n${formatMagentoContext(magento.products)}`);
  const details = formatDetails(magento.products);
  if (details) parts.push(`FICHA E DESCRIÇÃO DO PRODUTO (Magento; use para dúvidas de medida, potência, voltagem, material, uso e conteúdo da embalagem; ignore preços citados aqui):\n${details}`);
  if (feed.length) parts.push(`DADOS DO FEED XML (descrição, marca, categoria, GTIN, link; NÃO use preço nem stock do feed):\n${formatFeedContext(feed)}`);
  if (!parts.length && loose) {
    parts.push("A busca automática não encontrou produto correspondente a esta mensagem. NÃO afirme que a loja vende nem que não vende: diga que vai confirmar com a equipe e pergunte o nome ou o SKU do produto.");
  }
  // Procurou de verdade e não existe: registra só o termo, para a aba "Buscas sem resultado".
  if (source && intent && magento.configured && magento.available && !magento.products.length && !feed.length) {
    await logSearchMiss(sb, hasImage ? image!.queries[0] : usedAd ? adQueries[0] : message, source);
  }
  // Mensagem solta (sem verbo de compra): usa o contexto se houver, mas nunca força encaminhamento por falta de produto.
  return { asked: intent, magento, feed, context: parts.join("\n\n") };
}

/** Contexto só com os produtos que o cliente quer comparar, conferidos agora no Magento. null = algum não foi confirmado. */
export async function compareContext(sb: any, skus: string[]): Promise<CatalogContext | null> {
  const found = (await Promise.all(skus.map(async (sku) => (await searchMagentoCatalog(sb, sku)).products.find((p) => p.sku === sku)))).filter((p): p is MagentoCatalogProduct => !!p);
  if (found.length < 2 || found.length < skus.length) return null;
  const feed = await searchFeedProducts(sb, skus, ""), details = formatDetails(found);
  return {
    asked: true, magento: { configured: true, available: true, products: found }, feed,
    context: `O CLIENTE QUER COMPARAR ESTES PRODUTOS, na ordem em que foram mostrados. Mostra em linhas curtas só as diferenças que constam nos dados (uso, potência, capacidade, medida, voltagem, preço a prazo e no Pix/boleto) e diz para que uso cada um serve melhor. Se faltar um dado, não adivinhes. Termina perguntando qual uso ele vai fazer ou qual prefere.\n\nDADOS DO MAGENTO (tempo real: preço, stock, disponibilidade):\n${formatMagentoContext(found)}${details ? `\n\nFICHA E DESCRIÇÃO DO PRODUTO:\n${details}` : ""}${feed.length ? `\n\nDADOS DO FEED XML (NÃO use preço nem stock do feed):\n${formatFeedContext(feed)}` : ""}`,
  };
}

/** Produto pedido sem estoque: procura outros do mesmo tipo que ESTÃO em estoque, para oferecer como parecidos. */
export async function addAlternatives(sb: any, c: CatalogContext): Promise<CatalogContext> {
  const base = c.magento.products[0];
  if (!base || c.magento.products.some((p) => p.inStock !== false)) return c;
  const kind = searchTokens(base.name).filter((t) => !/\d/.test(t)).slice(0, 2).join(" ");
  if (!kind) return c;
  const r = await searchMagentoCatalog(sb, kind);
  const known = new Set(c.magento.products.map((p) => p.sku));
  const found = r.products.filter((p) => p.inStock === true && !known.has(p.sku)).slice(0, 3);
  if (!found.length) return c;
  const feed = await searchFeedProducts(sb, found.map((p) => p.sku), base.name);
  return {
    ...c, magento: { ...c.magento, products: [...c.magento.products, ...found] }, feed: [...c.feed, ...feed.filter((f) => found.some((p) => p.sku === f.product_id))],
    context: `${c.context}\n\nALTERNATIVAS EM ESTOQUE (parecidas, NÃO iguais ao pedido; oferece também avisar quando o original voltar):\n${formatMagentoContext(found)}`,
  };
}

/** Motivo do encaminhamento para pessoa quando o Magento não confirma o produto (null = tudo certo). */
export function catalogHandoffReason(c: CatalogContext): string | null {
  if (!c.asked) return null;
  if (!c.magento.configured) return "Consulta de produtos não configurada no sistema.";
  if (!c.magento.available) return `Não foi possível consultar os dados de produtos em tempo real${c.magento.error ? ` (${c.magento.error})` : ""}.`;
  if (c.magento.products.length === 0) return c.feed.length
    ? `Produto parecido localizado (${c.feed[0].product_id}), mas sem confirmação de preço e estoque atuais (inativo ou sem cadastro).`
    : "Produto não localizado no sistema de dados.";
  return null;
}
