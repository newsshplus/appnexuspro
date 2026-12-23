// Leitura dos códigos (SKU, código do fabricante, EAN e NCM) nas abas do Compras China.
// Usado pela tela e pelo servidor, para os dois enxergarem as mesmas linhas. Não altera nada.
// As abas não seguem um padrão: a coluna muda de lugar, o título às vezes está errado ("NCM" sobre os SKUs) e o NCM às vezes
// está no campo do código de barras. Por isso o título só indica onde procurar; quem decide é o conteúdo da célula.

export type Rows = string[][];
export interface CodeRow {
  sheet: string; row: number; name: string; sku: string; code: string; qty: number | null;
  /** Ordem no tempo: data do bloco em dias, ou null. `block` desempata dentro da aba. */
  day: number | null; block: number; quote: string;
  eans: string[]; eanCell: string; eanCol: number;
  ncms: string[]; ncmCell: string; ncmCol: number | null;
  /** Código de 10 dígitos da China: serve só para os 6 primeiros. */
  hs: string[]; ncmInEan: boolean;
}
export interface Used { value: string; rows: CodeRow[]; last: CodeRow }
export interface CodeProduct { key: string; sku: string; codes: string[]; name: string; rows: CodeRow[]; eans: Used[]; ncms: Used[]; noEan: CodeRow[]; noNcm: CodeRow[]; badEan: CodeRow[]; hs: string[]; lastNcm: CodeRow | null }

const txt = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ").trim();
const plain = (v: unknown) => txt(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const digits = (v: unknown) => txt(v).replace(/\D/g, "");
/** SKU só de números perde o zero à esquerda em algumas abas: 00966 e 966 são o mesmo. */
export const skuKey = (v: unknown) => { const s = txt(v).toUpperCase().replace(/\s+/g, ""); return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, "") : s; };
export const ncmFormat = (n: string) => `${n.slice(0, 4)}.${n.slice(4, 6)}.${n.slice(6, 8)}`;

/** GTIN de 12, 13 ou 14 dígitos com o dígito verificador certo. */
export function validEan(v: string): boolean {
  if (!/^\d{12,14}$/.test(v) || /^0+$/.test(v)) return false;
  return [...v].reverse().reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}
export const validNcm = (v: string) => /^\d{8}$/.test(v) && Number(v.slice(0, 2)) >= 1 && Number(v.slice(0, 2)) <= 97 && v.slice(0, 2) !== "77";

const EAN = /(?<!\d)\d{12,14}(?!\d)/g, NCM = /(?<![\d.])(\d{4}\.\d{2}\.\d{2}|\d{8})(?![\d.]*\d)/g;
export const eansIn = (v: unknown) => [...new Set(txt(v).match(EAN) || [])];
export const ncmsIn = (v: unknown) => [...new Set((txt(v).match(NCM) || []).map(digits).filter(validNcm))];
const hsIn = (v: unknown) => [...new Set((txt(v).match(/(?<!\d)\d{10}(?!\d)/g) || []).filter((h) => validNcm(h.slice(0, 8))))];

const DAY = 86_400_000;
/** Datas digitadas de vários jeitos (30/07/22, 5/17/2022). Quando dia e mês servem dos dois lados, vale dia/mês. */
export function dayIn(v: unknown): number | null {
  const m = txt(v).match(/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/); if (!m) return null;
  let d = Number(m[1]), mo = Number(m[2]); const y = Number(m[3].length === 2 ? `20${m[3]}` : m[3]); if (mo > 12 && d <= 12) [d, mo] = [mo, d];
  if (d < 1 || d > 31 || mo < 1 || mo > 12 || y < 2010 || y > 2040) return null; return Math.floor(Date.UTC(y, mo - 1, d) / DAY);
}

const isQuote = (r: string[]) => plain(r[0]) === "quote";
/** Título dos itens: devolve a coluna do código do fabricante, de onde as outras são contadas. */
export function codeColumn(r: string[]): number { const p = r.map(plain); return p.filter((x) => /^(foto|produto|caracteristica|qty|valor de compra)$/.test(x)).length >= 2 ? p.findIndex((x) => /^cod(igo)? (do |de )?fab/.test(x)) : -1; }

function cleanSku(v: string): string {
  const s = txt(v); if (!s || eansIn(s).length || (ncmsIn(s).length && /\d{4}\.\d{2}/.test(s))) return "";
  const said = s.match(/\bSKU\s*:?\s*([A-Z0-9][\w./-]{2,})/i); if (said) return said[1];
  return s.length <= 40 && s.split(/\s+/).length <= 4 && /\d/.test(s) && !/[:\n]|\bou\b/i.test(s) ? s : "";
}

export function readSheet(sheet: string, rows: Rows): CodeRow[] {
  // Coluna do NCM da aba: pelo título ou, sem ele, pela coluna à direita onde os NCMs mais aparecem.
  const count = new Map<number, number>(); let first = -1;
  for (const r of rows) {
    const c = codeColumn(r); if (c >= 0 && first < 0) first = c;
    r.forEach((v, j) => { if (first < 0 || j <= first + 8) return; if (/^(ncm|ncms)$|\bncms?$/.test(plain(v)) && plain(v).length < 30) count.set(j, (count.get(j) || 0) + 3); else if (/\d{4}\.\d{2}\.\d{2}/.test(v) ? ncmsIn(v).length : /^\s*\d{8}\b/.test(v) && ncmsIn(v).length) count.set(j, (count.get(j) || 0) + 1); });
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0], ncmCol = best && best[1] >= 2 ? best[0] : null;
  const out: CodeRow[] = []; let col = -1, block = 0, day: number | null = null, quote = "", head = false;
  rows.forEach((r, i) => {
    if (isQuote(r)) { col = -1; block++; day = null; quote = ""; head = true; return; }
    const c = codeColumn(r); if (c >= 0) { col = c; head = false; return; }
    if (head) { if (!quote && /^\d/.test(txt(r[0]))) quote = txt(r[0]); for (const v of r) { const d = dayIn(v); if (d !== null && (day === null || d > day)) day = d; } return; }
    if (col < 0 || /^total/.test(plain(r[0])) || /^total/.test(plain(r[1]))) return;
    const eanCol = col + 2, rawCode = txt(r[col]), codeHs = [...hsIn(rawCode), ...ncmsIn(rawCode)], said = /\b(hs|ncm)\b/i.test(rawCode), eanCell = txt(r[eanCol]), qty = Number(txt(r[col - 3]).replace(/\./g, "").replace(",", "."));
    const code = said || rawCode.length > 60 || !/[a-z0-9]{3,}/i.test(rawCode.replace(/[^a-z0-9]/gi, "")) || /^free$/i.test(rawCode) ? "" : rawCode.replace(/\s+/g, " "), sku = cleanSku(txt(r[col + 1])), name = txt(r[1]) || txt(r[2]).split("\n")[0];
    const main = ncmCol !== null ? txt(r[ncmCol]) : "", ncms = ncmsIn(main).slice(0, 1), hs = [...hsIn(eanCell), ...(said ? codeHs.filter((x) => x.length === 10) : [])]; let ncmInEan = false;
    if (!ncms.length) for (let j = col + 3; j < r.length; j++) { const v = txt(r[j]); if (j !== ncmCol && (/\d{4}\.\d{2}\.\d{2}/.test(v) || /\bncm\b/i.test(v)) && ncmsIn(v).length) { ncms.push(ncmsIn(v)[0]); break; } }
    if (!ncms.length && !eansIn(eanCell).length && ncmsIn(eanCell).length) { ncms.push(ncmsIn(eanCell)[0]); ncmInEan = true; }
    if (hsIn(eanCell).length) ncmInEan = true;
    if (!sku && !code) return;
    out.push({ sheet, row: i + 1, name, sku, code, qty: Number.isFinite(qty) && qty > 0 ? qty : null, day, block, quote, eans: eansIn(eanCell), eanCell, eanCol, ncms, ncmCell: main, ncmCol, hs, ncmInEan });
  });
  return out;
}

/** Mais recente primeiro: pela data do bloco; sem data, pela posição na aba. */
export const newer = (a: CodeRow, b: CodeRow) => (b.day ?? 0) - (a.day ?? 0) || b.block - a.block || b.row - a.row;
const use = (rows: CodeRow[], of: (r: CodeRow) => string[]): Used[] => { const m = new Map<string, CodeRow[]>(); for (const r of rows) for (const v of of(r)) m.set(v, [...(m.get(v) || []), r]); return [...m].map(([value, l]) => ({ value, rows: l, last: [...l].sort(newer)[0] })).sort((a, b) => newer(a.last, b.last)); };

/** Nome que mais se repete; no empate, o mais recente que não pareça um recado (mais de 60 letras). */
const common = (names: string[]) => { const m = new Map<string, number>(); for (const n of names) if (n) m.set(n, (m.get(n) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || Number(a[0].length > 60) - Number(b[0].length > 60))[0]?.[0] || ""; };

/** Junta as linhas do mesmo produto: pelo SKU; sem SKU, pelo código do fabricante dentro da mesma aba. */
export function groupProducts(all: CodeRow[]): CodeProduct[] {
  const codeKey = (r: CodeRow) => `${r.sheet}|${skuKey(r.code)}`, skus = new Map<string, Set<string>>();
  for (const r of all) if (r.sku && r.code) { const k = codeKey(r); skus.set(k, (skus.get(k) || new Set()).add(skuKey(r.sku))); }
  const m = new Map<string, CodeRow[]>();
  for (const r of all) { const own = r.sku ? [skuKey(r.sku)] : [...(skus.get(codeKey(r)) || [])], k = own.length === 1 ? `sku:${own[0]}` : `cod:${codeKey(r)}`; m.set(k, [...(m.get(k) || []), r]); }
  return [...m].map(([key, rows]): CodeProduct => {
    const l = [...rows].sort(newer), good = (r: CodeRow) => r.eans.filter(validEan);
    return { key, sku: l.find((r) => r.sku)?.sku || "", codes: [...new Set(l.map((r) => r.code).filter(Boolean))], name: common(l.map((r) => r.name)), rows: l, eans: use(l, good), ncms: use(l, (r) => r.ncms), noEan: l.filter((r) => !r.eans.length), noNcm: l.filter((r) => !r.ncms.length), badEan: l.filter((r) => r.eans.length > 0 && !good(r).length), hs: [...new Set(l.flatMap((r) => r.hs))], lastNcm: l.find((r) => r.ncms.length) || null };
  });
}
export const readAll = (sheets: Record<string, Rows>, skip: Set<string>) => Object.entries(sheets).flatMap(([n, r]) => (skip.has(n) || /^ex:?\s*modelo/i.test(n) ? [] : readSheet(n, r)));
export const NOT_SUPPLIER = new Set(["IMPORTAÇÕES", "Planner - Datas Comemorativas", "Clif", "DI", "FRETES", "Fabrica ou Representante", "HC POR ANO", "ListaSKU"]);

export const colLetter = (j: number): string => (j >= 26 ? colLetter(Math.floor(j / 26) - 1) : "") + String.fromCharCode(65 + (j % 26));
export type Kind = "ean" | "ncm";
export interface Fix { sheet: string; row: number; col: number; cell: string; before: string; after: string }
/** O que gravar em uma linha. Nunca apaga observação: troca só o código dentro da célula. Texto = motivo para não mexer. */
export function fixFor(r: CodeRow, kind: Kind, value: string): Fix | string {
  // Aba sem coluna de NCM, mas com o NCM no campo do código de barras: corrige onde ele está.
  const there = kind === "ncm" && r.ncmCol === null && r.ncmInEan && r.ncms.length > 0, col = kind === "ean" || there ? r.eanCol : r.ncmCol, before = kind === "ean" || there ? r.eanCell : r.ncmCell; if (col === null) return "esta aba não tem coluna de NCM";
  const found = kind === "ean" ? before.match(EAN) || [] : (before.match(NCM) || []).filter((x) => validNcm(digits(x))), after = kind === "ean" ? value : ncmFormat(value);
  if (new Set(found.map(digits)).size > 1) return "a célula tem mais de um código";
  if (found.length === 1 && digits(found[0]) === value) return "já está certo";
  if (!found.length && before) return kind === "ean" && r.ncmInEan ? "o lugar do EAN está ocupado por um NCM" : "a célula tem outra informação";
  return { sheet: r.sheet, row: r.row, col, cell: `${colLetter(col)}${r.row}`, before, after: before ? before.replace(found[0], after) : after };
}

// ---------- Dados do pedido, no alto de cada bloco ----------
const LABEL: Record<string, RegExp> = { kg: /^peso( kg)?$/, cbm: /^cbm$/, qty: /^qty$/, invoice: /^invoice$/, consolidado: /^consolidado$/, trade: /^trade$/, embarque: /embarcado/, previsao: /previsao/, chegada: /chegada no nosso/ };
export const brDate = (v: unknown) => { const d = dayIn(v); return d === null ? "" : new Date(d * DAY).toISOString().slice(0, 10).split("-").reverse().join("/"); };
/** Lê os valores embaixo dos títulos, seja qual for a coluna. Sem títulos na linha, devolve null (formato antigo). */
export function blockInfo(labels: string[], values: string[]): Record<keyof typeof LABEL, string> | null {
  const p = labels.map(plain); if (p.filter((x) => Object.values(LABEL).some((l) => l.test(x))).length < 3) return null;
  return Object.fromEntries(Object.entries(LABEL).map(([k, re]) => { const j = p.findIndex((x) => re.test(x)); return [k, j < 0 ? "" : txt(values[j])]; })) as Record<string, string>;
}
/** "Pronto desde 01/06" é mercadoria pronta na fábrica, não chegada. */
export const arrivedOn = (v: string) => (/pronto|previs/i.test(v) ? "" : brDate(v));
/** Títulos trocados ou vazios ao lado do código do fabricante voltam a ser SKU e BARCODE. */
export function fixHeader(header: string[]): string[] {
  const c = header.map(plain).findIndex((x) => /^cod(igo)? (do |de )?fab/.test(x)); if (c < 0) return header; const h = [...header];
  if (/^(ncm)?$/.test(plain(h[c + 1]))) h[c + 1] = "SKU"; if (!plain(h[c + 2])) h[c + 2] = "BARCODE"; return h;
}
/** Volume em m³ de medidas escritas no texto, como "72.5 x 47.2 x 82cm". Só com a unidade escrita. */
export function volumeIn(v: unknown): number | null {
  const m = txt(v).replace(/,/g, ".").match(/(\d+(?:\.\d+)?)\s*(?:cm|mm)?\s*[x*×]\s*(\d+(?:\.\d+)?)\s*(?:cm|mm)?\s*[x*×]\s*(\d+(?:\.\d+)?)\s*(cm|mm)\b/i); if (!m) return null;
  const n = (Number(m[1]) * Number(m[2]) * Number(m[3])) / (m[4].toLowerCase() === "mm" ? 1e9 : 1e6); return n >= 0.0001 && n <= 10 ? n : null;
}

// ---------- Qual NCM usar ----------
export interface NcmInfo { exists: boolean | null; text: string; ii: string; ipi: string }
const pct = (v: string) => { const m = String(v || "").replace(",", ".").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : /nt|isent/i.test(v || "") ? 0 : null; };
export const taxOf = (i?: NcmInfo) => { if (!i) return null; const a = pct(i.ii), b = pct(i.ipi); return a === null || b === null ? null : ((1 + a / 100) * (1 + b / 100) - 1) * 100; };
export interface Advice { value: string; why: string; note: string }
/** O último utilizado, desde que ainda exista. Imposto menor é só aviso: o NCM certo é o que descreve o produto. */
export function ncmAdvice(p: CodeProduct, info: Map<string, NcmInfo>): Advice | null {
  if (!p.ncms.length) return null; const dead = (v: string) => info.get(v)?.exists === false, ok = p.ncms.filter((n) => !dead(n.value)); if (!ok.length) return null;
  const best = ok[0], skipped = p.ncms[0] !== best, mine = taxOf(info.get(best.value)), cheap = ok.slice(1).map((n) => ({ v: n.value, t: taxOf(info.get(n.value)) })).filter((x) => x.t !== null && mine !== null && x.t < mine - 0.05).sort((a, b) => a.t! - b.t!)[0];
  return { value: best.value, why: skipped ? `é o mais recente que ainda existe na tabela; o último usado, ${ncmFormat(p.ncms[0].value)}, não existe mais` : p.ncms.length === 1 ? "é o único usado neste produto" : "foi o último utilizado", note: cheap ? `${ncmFormat(cheap.v)} paga menos imposto (${cheap.t!.toFixed(1)}% contra ${mine!.toFixed(1)}%, II com IPI), mas só serve se descrever mesmo o produto. Confirme com o despachante.` : "" };
}
/** EAN do site, se válido; senão o mais recente da planilha. */
export function eanAdvice(p: CodeProduct, site: string): Advice | null {
  if (validEan(site)) return { value: site, why: p.eans.some((e) => e.value === site) ? "está na planilha e é o do site" : "é o do site", note: "" };
  return p.eans.length ? { value: p.eans[0].value, why: p.eans.length === 1 ? "é o único usado neste produto" : "foi o último utilizado", note: p.eans.length > 1 ? "Confira se não são versões diferentes, como 110V e 220V: cada uma tem o seu EAN." : "" } : null;
}
