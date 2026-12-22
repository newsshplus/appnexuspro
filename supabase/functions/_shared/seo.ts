// Regras de SEO do produto, sem rede: usadas pelo servidor (gerar/salvar) e pela tela (nota ao editar).
// A nota mede critérios de texto que dá para conferir. Não é posição no Google.

export interface SeoText { name: string; meta_title: string; meta_description: string; short_description: string; description: string }
export type SeoField = keyof SeoText;
export const SEO_FIELDS: SeoField[] = ["name", "meta_title", "meta_description", "short_description", "description"];
export interface FieldScore { score: number; missing: string[] }

const NAMED: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ordm: "º", ordf: "ª", deg: "°", ndash: "–", mdash: "—", bull: "•", hellip: "…", reg: "®", trade: "™", copy: "©", times: "×", plusmn: "±", frac12: "½", frac14: "¼", frac34: "¾", micro: "µ", sup2: "²", sup3: "³", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·", Omega: "Ω", ccedil: "ç", Ccedil: "Ç" };
const MARK: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", uml: "\u0308", ring: "\u030a" };
export const decodeEntities = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|[a-z]+\d*);/gi, (all, e: string) => {
  if (e[0] === "#") { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
  if (NAMED[e]) return NAMED[e];
  const m = e.match(/^([a-z])(acute|grave|circ|tilde|uml|ring)$/i); return m ? (m[1] + MARK[m[2].toLowerCase()]).normalize("NFC") : all;
});
const noCode = (html: string) => String(html || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|template)\b[\s\S]*?(<\/\1\s*>|$)/gi, "");
/** Texto como a pessoa lê, uma linha por bloco. */
export const plain = (html: string) => decodeEntities(noCode(html).replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr|\/ul|\/ol|\/table)\b[^>]*>/gi, "\n").replace(/<\/t[dh]\s*>/gi, " ").replace(/<\/?[a-z!][^>]*>/gi, "").replace(/\{\{[\s\S]*?\}\}/g, "")).replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();

const TAGS: Record<string, string> = { p: "p", div: "p", h1: "h2", h2: "h2", h3: "h3", h4: "h3", h5: "h3", h6: "h3", ul: "ul", ol: "ol", li: "li", strong: "strong", b: "strong", em: "em", i: "em", br: "br", table: "table", thead: "thead", tbody: "tbody", tr: "tr", td: "td", th: "th" };
/** Só marcação de texto, sem atributo nenhum. O que sobrar de "<" vira texto: o resultado é seguro para mostrar e para salvar. */
export function cleanHtml(html: string): string {
  const out: string[] = []; let at = 0; const src = noCode(html), re = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi, text = (s: string) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  for (let m = re.exec(src); m; m = re.exec(src)) { out.push(text(src.slice(at, m.index))); at = m.index + m[0].length; const t = TAGS[m[2].toLowerCase()]; if (t) out.push(t === "br" ? "<br>" : `<${m[1]}${t}>`); }
  out.push(text(src.slice(at)));
  return out.join("").replace(/<p>(\s|&nbsp;|<br>)*<\/p>/g, "").trim();
}
/** Fotos, vídeos e links de arquivo do texto antigo: não podem sumir quando a descrição é trocada. */
export function mediaOf(html: string): string[] {
  const src = noCode(html), out: string[] = [];
  for (const re of [/<iframe\b[\s\S]*?<\/iframe\s*>/gi, /<video\b[\s\S]*?<\/video\s*>/gi, /<img\b[^>]*>/gi, /<a\b[^>]*href=(["'])[^"']+\.(?:pdf|zip|docx?|xlsx?)[^"']*\1[^>]*>[\s\S]*?<\/a\s*>/gi, /\{\{(?:widget|block)\b[\s\S]*?\}\}/gi]) out.push(...(src.match(re) || []));
  return out.filter((x, i) => out.findIndex((y) => y.includes(x)) === i);
}
export const withMedia = (html: string, media: string[]) => cleanHtml(html) + media.filter((m) => !html.includes(m)).map((m) => `\n<p>${m}</p>`).join("");

const fold = (s: string) => decodeEntities(String(s || "")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const SMALL = new Set("a o as os um uma de da do das dos e em no na nos nas com sem para por ao aos pra que se ou".split(" "));
export const wordsOf = (s: string) => fold(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !SMALL.has(w));
const stem = (w: string) => w.replace(/(oes|aes|aos)$/, "ao").replace(/(ais)$/, "al").replace(/s$/, "");
const stems = (s: string) => new Set(wordsOf(s).map(stem));
const covers = (text: Set<string>, term: string) => { const w = wordsOf(term).map(stem); return w.length > 0 && w.every((x) => text.has(x)); };

/** Começo do nome, que é o que as pessoas pesquisam: sem código, medida ou marca do fim. */
export function seeds(name: string): string[] {
  const w = name.split(/\s+[-–|]\s+/)[0].split(/\s+/).filter((x) => /[a-zà-ú]/i.test(x) && !/\d/.test(x) && !/^(pol|polegadas?|mm|cm|kg|pcs|pecas|peças)\.?$/i.test(x)).map((x) => x.replace(/[.,;:()]+/g, ""));
  const trim = (l: string[]) => { const c = [...l]; while (c.length && SMALL.has(fold(c[c.length - 1]))) c.pop(); return c.join(" ").toLowerCase(); };
  return [...new Set([trim(w.slice(0, 4)), trim(w.slice(0, 3)), trim(w.slice(0, 2))])].filter((x) => x.length > 2);
}
const ASK = new Set("preco comprar onde barato melhor valor usado olx mercado livre amazon shopee magalu qual como que serve usar tipos fotos imagem desenho".split(" "));
/** Separa o que as pessoas pesquisam e descreve este produto do que fala de outra marca, medida ou variação. */
export function sortTerms(found: string[], source: string): { use: string[]; related: string[] } {
  const own = stems(source), sizes = numbers(source), kind = seeds(source.split("\n")[0])[0]?.split(" ")[0] || "", use: string[] = [], related: string[] = [];
  for (const f of found) {
    const t = fold(f).trim(), w = wordsOf(t); if (!w.length || w.some((x) => ASK.has(x)) || use.includes(f.trim()) || related.includes(f.trim())) continue;
    // Outra medida é outro produto. Palavra sozinha só vale quando é o próprio tipo do produto.
    ((w.length > 1 || fold(kind) === t) && covers(own, t) && [...numbers(t)].every((x) => sizes.has(x)) ? use : related).push(f.trim());
  }
  // "torquímetro de alta" é só o começo de "torquímetro de alta precisão".
  const full = use.filter((x) => !x.includes(" ") || !use.some((y) => y !== x && y.startsWith(`${x} `)));
  return { use: full.slice(0, 8), related: related.slice(0, 8) };
}

const has = (missing: string[], ok: boolean, pts: number, tip: string) => { if (ok) return pts; missing.push(tip); return 0; };
/** Nota de 0 a 100 do campo e o que falta para subir. */
export function scoreField(field: SeoField, value: string, terms: string[], name: string): FieldScore {
  const text = plain(value), missing: string[] = [], n = text.length, bag = stems(text); if (!n) return { score: 0, missing: ["Está vazio"] };
  const main = terms[0] || seeds(name)[1] || seeds(name)[0] || name, hits = terms.length ? terms.filter((t) => covers(bag, t)).length / Math.min(terms.length, 4) : Number(covers(bag, main)), first = stems(text.split(" ").slice(0, 6).join(" ")), caps = text.replace(/[^A-ZÀ-Ú]/g, "").length > text.replace(/[^a-zà-ú]/gi, "").length * 0.7;
  const near = (lo: number, hi: number, pts: number) => { if (n >= lo && n <= hi) return pts; missing.push(n < lo ? `Curto: ${n} letras, o ideal é de ${lo} a ${hi}` : `Longo: ${n} letras, o ideal é até ${hi}`); return Math.max(0, Math.round(pts * (n < lo ? n / lo : 1 - (n - hi) / hi))); };
  const clean = (pts: number) => has(missing, !caps, pts, "Está todo em maiúsculas");
  let s = 0;
  if (field === "name" || field === "meta_title") {
    s = near(field === "name" ? 40 : 35, field === "name" ? 80 : 60, 35) + has(missing, covers(bag, main), 20, `Não traz o termo principal: ${main}`) + has(missing, fold(text).includes(fold(main)), 10, `O termo não está como as pessoas pesquisam: ${main}`) + has(missing, covers(first, main) || covers(first, seeds(name)[2] || main), 15, "O termo principal não está no começo") + clean(10);
    const w = wordsOf(text); s += has(missing, new Set(w).size === w.length, 10, "Repete palavras");
  } else if (field === "meta_description") {
    s = near(120, 160, 40) + has(missing, covers(bag, main), 30, `Não traz o termo principal: ${main}`) + has(missing, wordsOf(text).length > wordsOf(name).length + 4, 15, "Só repete o nome do produto") + has(missing, /\b(confira|veja|compre|conheca|garanta|aproveite|peca|encontre|escolha)\b/.test(fold(text)), 10, "Não convida a pessoa a agir") + clean(5);
  } else if (field === "short_description") {
    const items = (value.match(/<li\b/gi) || []).length;
    s = near(80, 500, 30) + (items >= 3 ? 30 : has(missing, false, 0, "Não está em tópicos") + items * 8) + has(missing, covers(bag, main), 25, `Não traz o termo principal: ${main}`) + has(missing, wordsOf(text).length > wordsOf(name).length + 4, 15, "Só repete o nome do produto");
  } else {
    const count = text.split(/\s+/).length; if (count < 120) missing.push(`Só ${count} palavras, o ideal são 120 ou mais`);
    s = Math.round(30 * Math.min(1, count / 120)) + has(missing, /<h[23]\b/i.test(value), 15, "Sem subtítulos") + has(missing, /<li\b|<td\b/i.test(value), 15, "Sem lista de características") + Math.round(30 * Math.min(1, hits)) + has(missing, text.split("\n").every((l) => l.length < 600), 10, "Tem parágrafo longo demais");
    if (hits < 1) missing.push("Faltam termos que as pessoas pesquisam");
  }
  return { score: Math.max(0, Math.min(100, s)), missing };
}
/** Melhora relativa. Sem texto antes não existe percentual: a tela mostra "novo". */
export const gainPct = (before: number, after: number) => (before > 0 ? Math.round((after / before - 1) * 100) : null);

const numbers = (s: string) => new Set((fold(plain(s)).match(/\d+(?:[.,/]\d+)*/g) || []).map((x) => x.replace(",", ".").replace(/^0+(?=\d)/, "").replace(/\.0+$/, "")));
const CLAIMS = ["garantia", "certificad", "inmetro", "frete gratis", "entrega rapida", "pronta entrega", "envio imediato", "promocao", "desconto", "melhor preco", "menor preco", "parcel", "importad", "original", "numero 1", "lider de mercado", "mais vendid", "vitalici", "nota fiscal", "a prova d", "inoxidavel", "antiferrugem", "anticorros", "ergonomic", "isolad", "iso ", "abnt", "din "];
/** Números e promessas que não estão nos dados do produto. */
export function invented(text: string, source: string): string[] {
  const known = numbers(source), base = fold(plain(source)) + " ", t = fold(plain(text)) + " ";
  return [...[...numbers(text)].filter((x) => !known.has(x)), ...CLAIMS.filter((c) => t.includes(c) && !base.includes(c)).map((c) => c.trim())];
}
/** Medidas e códigos que existiam no texto antigo e não aparecem no novo. */
export const lostNumbers = (before: string, after: string) => { const now = numbers(after); return [...numbers(before)].filter((x) => !now.has(x)); };
/** Tira só a frase ou o item com dado inventado, mantendo o resto. */
export function dropInvented(html: string, source: string): string {
  const inner = (s: string) => s.split(/(?<=[.!?])\s+/).filter((x) => !invented(x, source).length).join(" ");
  if (!/<(p|li|h[23]|td)\b/i.test(html)) return inner(html);
  return html.replace(/<(p|li|h2|h3)>([\s\S]*?)<\/\1>/g, (all, tag, body) => { if (!invented(body, source).length) return all; const kept = tag === "p" && !/</.test(body) ? inner(body) : ""; return kept ? `<${tag}>${kept}</${tag}>` : ""; }).replace(/<tr>((?!<\/tr>)[\s\S])*<\/tr>/g, (r) => (invented(r, source).length ? "" : r)).replace(/<(ul|ol)>\s*<\/\1>/g, "").replace(/<h([23])>[^<]*<\/h\1>\s*(?=<h[23]>|$)/g, "").trim();
}
/** Texto da IA pronto para comparar: limpo, sem invenção, dentro do tamanho. Vazio quando não sobra nada útil. */
export function finish(raw: Partial<Record<SeoField, unknown>>, source: string): SeoText {
  const s = (k: SeoField) => (typeof raw[k] === "string" ? (raw[k] as string) : ""), line = (k: SeoField, max: number) => { const t = plain(s(k)).replace(/\s+/g, " "); return !t || t.length > max ? "" : t; };
  const title = (k: SeoField, max: number) => { const t = line(k, max); return invented(t, source).length ? "" : t; };
  return { name: title("name", 110), meta_title: title("meta_title", 70), meta_description: dropInvented(line("meta_description", 175), source), short_description: dropInvented(cleanHtml(s("short_description")), source), description: dropInvented(cleanHtml(s("description")), source) };
}
/** Novo só entra marcado quando pontua mais que o antigo. */
export function compare(before: SeoText, after: SeoText, terms: string[]) {
  return Object.fromEntries(SEO_FIELDS.map((f) => { const a = scoreField(f, before[f], terms, before.name), b = scoreField(f, after[f], terms, before.name); return [f, { before: a.score, after: b.score, gain: gainPct(a.score, b.score), better: !!after[f] && b.score > a.score, missing: a.missing, still: b.missing }]; })) as Record<SeoField, { before: number; after: number; gain: number | null; better: boolean; missing: string[]; still: string[] }>;
}
/** Resposta da IA: aceita texto em volta e bloco de código. */
export function readJson(raw: string): Record<string, unknown> | null {
  const t = String(raw || ""), a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b <= a) return null;
  try { const j = JSON.parse(t.slice(a, b + 1)); return j && typeof j === "object" ? j : null; } catch { return null; }
}
