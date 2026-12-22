// Regras puras: "quero o segundo", link de produto, conta de quantidade e parcelas, e-mail digitado errado e compra para empresa.
import { cardPart, conditions, pixPart } from "./bot-price.ts";
import { acceptsQuote } from "./bot-quote.ts";
import { extractCnpj } from "./cnpj.ts";
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bare = (t: unknown) => plain(t).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/* ---------- "Quero o segundo" ---------- */
const ORDER = ["primeir", "segund", "terceir", "quart", "quint"];
/** Posição (0 = primeiro) entre os `total` produtos mostrados. null = não escolheu por posição ou citou mais de uma. */
export function pickedIndex(text: string, total: number): number | null {
  const t = bare(text);
  if (total < 2 || !t || t.split(" ").length > 9 || /\b(?:feira|na segunda|na terca|na quarta|na quinta|dia|semana|vez|pedido|andar|parcela|reais)\b/.test(t)) return null;
  const hits = new Set<number>();
  for (const m of t.matchAll(/\b(?:o|a|do|da|no|esse|essa|opcao|numero|modelo) (primeir|segund|terceir|quart|quint)[oa]\b|\b(primeir|segund|terceir|quart|quint)[oa] (?:opcao|modelo|produto|item|foto|link)\b/g)) hits.add(ORDER.indexOf(m[1] || m[2]));
  if (/^(?:primeir|segund|terceir|quart|quint)[oa]$/.test(t) && t !== "segunda" && t !== "quarta" && t !== "quinta") hits.add(ORDER.indexOf(t.slice(0, -1)));
  for (const m of t.matchAll(/\b(?:opcao|numero|modelo) (\d)\b|\b(?:quero|prefiro|gostei|vou levar|levo|manda|separa|vou querer|e|sobre) (?:d?[oa]|n[oa]) (\d)\b(?! (?:unidades?|pecas?|x|v|volts?|mm|cm|kg|m)\b)|^[oa] (\d)$/g)) hits.add(Number(m[1] || m[2] || m[3]) - 1);
  if (/\b(?:o|a|do|da) ultim[oa]\b/.test(t) && !/\bultim[oa] (?:compra|pedido|preco|valor)\b/.test(t)) hits.add(total - 1);
  const [i] = hits;
  return hits.size === 1 && i >= 0 && i < total ? i : null;
}

/* ---------- Link de produto ---------- */
export type ProductLink = { url: string; host: string; slug: string; words: string };
const NOT_PRODUCT = /(?:^|\.)(?:instagram|facebook|fb|youtube|youtu|tiktok|wa|whatsapp|goo|google|bit|maps|t|x|twitter|linktr|pinterest)\.[a-z.]+$/;
/** Primeiro link do texto que parece página de produto, com as palavras do endereço. */
export function productLink(text: string): ProductLink | null {
  for (const m of String(text || "").matchAll(/https?:\/\/[^\s<>"')]+/gi)) {
    let u: URL; try { u = new URL(m[0].replace(/[.,;!?]+$/, "")); } catch { continue; }
    const host = u.hostname.replace(/^(?:www|m)\./, "").toLowerCase();
    if (NOT_PRODUCT.test(host) || /checkout|carrinho|\bcart\b|payment|pagamento|login|customer|account/i.test(u.pathname)) continue;
    const parts = u.pathname.split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } }).filter(Boolean);
    // O nome costuma ser o trecho com mais palavras (em outros sites o último é só um código).
    const score = (p: string) => p.split("-").filter((w) => /[a-z]{3,}/i.test(w)).length;
    const best = parts.reduce((a, p) => (score(p) >= score(a) ? p : a), "").replace(/\.html?$/i, "");
    const words = plain(best).split(/[-_+\s]+/).filter((w) => /^[a-z0-9]{2,}$/.test(w) && !/^\d{6,}$/.test(w) && !/^(?:mlb|jm|com|de|da|do|para|html?)$/.test(w)).slice(0, 8).join(" ");
    if (score(best) >= 1) return { url: m[0], host, slug: best, words };
  }
  return null;
}
export const withLink = (text: string, link: ProductLink, sku: string): string => `${text.replace(/https?:\/\/[^\s<>"')]+/gi, " ").replace(/\s+/g, " ").trim() || (sku ? "Quero saber deste produto" : "Vocês têm")} ${sku ? `(SKU ${sku})` : link.words}`.trim();

/* ---------- Conta de quantidade e parcelas ---------- */
const MATH_FILLER = /^(?:e|quanto|fica|ficam|ficaria|sai|saem|sairia|custa|custam|da|dao|daria|qual|o|a|os|as|valor|preco|total|de|do|da|em|no|na|por|se|eu|levar|pegar|comprar|quiser|for|fizer|fazer|dividir|dividido|parcelar|parcelado|parcelas?|vezes|x|cartao|credito|unidades?|unds?|pecas?|pcs|dess[ea]s?|dest[ea]s?|deles|delas|ess[ea]s?|est[ea]s?|isso|pra|para|mim|com|cada|pix|vista|boleto|consigo|posso|pode|da pra|dele|dela|oi|ola|bom|boa|dia|tarde|noite|favor|carrinho|tudo|meu|\d{1,3}x?)$/;
/** "Quanto fica 3 unidades?", "e em 5x?". Citou outro produto, segue para a IA. */
export function asksMath(text: string): { quantity: number | null; times: number | null } | null {
  const t = bare(text);
  if (!t || t.split(" ").some((w) => !MATH_FILLER.test(w))) return null;
  const times = t.match(/\b(\d{1,2}) ?(?:x|vezes|parcelas)\b/), quantity = t.match(/\b(\d{1,3}) (?:unidades?|unds?|pecas?|pcs|dess[ea]s?|dest[ea]s?|deles|delas)\b/) || t.match(/\bquanto (?:fica|ficam|sai|saem|custa|custam|da) (\d{1,3})$/) || t.match(/\bse (?:eu )?(?:levar|pegar|comprar) (\d{1,3})$/);
  const n = times ? Number(times[1]) : null, q = quantity ? Number(quantity[1]) : null;
  if (!n && !q) return null;
  if (!q && !/\b(?:quanto|em|de|parcelar|dividir|pode|posso|valor)\b/.test(t)) return null;
  return { quantity: q && q >= 1 ? q : null, times: n && n >= 1 ? n : null };
}
/** `offer`: pergunta que o "sim" do cliente põe no carrinho (ver parseOffer). */
export function mathText(what: string, unit: number, quantity: number, times: number | null, offer: boolean): string {
  const total = r2(unit * quantity), few = times && times < 10 ? times : 0;
  return [
    `${quantity > 1 ? `${quantity}x ` : ""}${what}: *${brl(total)}* a prazo${quantity > 1 ? ` (${brl(r2(unit))} cada)` : ""}.`,
    few ? `${few === 1 ? `Em 1x no cartão, *${brl(total)}*` : `Em ${few}x, *${brl(r2(total / few))}* por parcela`}. Dá para fazer ${cardPart(total)}, ou ${pixPart(total)}.` : `${times && times > 10 ? "O parcelamento do site vai até 10x. " : ""}Fica ${conditions(total)}.`,
    "O frete é calculado no site.",
    offer ? `Quer que eu coloque ${quantity} no seu carrinho?` : "Quer que eu siga com o pedido?",
  ].join("\n\n");
}
/** Produto e quantidade da última pergunta "Quer que eu coloque N no seu carrinho?". */
export function parseOffer(text: unknown): { sku: string; quantity: number }[] {
  const t = String(text ?? ""), q = Number(t.match(/Quer que eu coloque (\d{1,3}) no seu carrinho\?\s*$/)?.[1]), skus = [...t.matchAll(/\(SKU ([^()]+)\)/g)];
  return q && skus.length === 1 ? [{ sku: skus[0][1].trim(), quantity: q }] : [];
}

/* ---------- E-mail digitado errado ---------- */
const DOMAINS = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com.br", "yahoo.com", "icloud.com", "hotmail.com.br", "outlook.com.br"];
const VALID = new Set([...DOMAINS, "mail.com", "email.com", "ymail.com", "gmx.com", "live.com", "msn.com", "bol.com.br", "uol.com.br", "terra.com.br", "ig.com.br", "globo.com", "me.com", "proton.me", "googlemail.com", "rocketmail.com"]);
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_x, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
/** Endereço provável quando o domínio tem erro ("gmial.com", "gmail.con", "@gmail"). null = parece certo. */
export function emailFix(text: string): { typed: string; fixed: string } | null {
  const m = [...String(text || "").toLowerCase().matchAll(/([a-z0-9._%+-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)*)/g)].pop();
  if (!m || VALID.has(m[2])) return null;
  const typed = `${m[1]}@${m[2]}`, bare1 = m[2].split(".")[0];
  if (m[2] === "gmail.com.br" || m[2] === "icloud.com.br") return { typed, fixed: `${m[1]}@${bare1}.com` };
  if (!m[2].includes(".")) { const d = DOMAINS.find((x) => distance(bare1, x.split(".")[0]) <= 1); return d ? { typed, fixed: `${m[1]}@${d}` } : null; }
  // Domínio de empresa parecido no nome, mas com outra terminação, não é erro.
  const near = DOMAINS.map((d) => ({ d, n: distance(m[2], d) })).sort((a, b) => a.n - b.n)[0];
  return near.n <= 2 && (distance(bare1, near.d.split(".")[0]) > 0 ? /^(?:com|con|co|cm|om|comm|com\.br)$/.test(m[2].split(".").slice(1).join(".")) : true) ? { typed, fixed: `${m[1]}@${near.d}` } : null;
}
export const emailAsk = (f: { typed: string; fixed: string }): string => `Só para conferir o e-mail: você escreveu ${f.typed}. O certo seria *${f.fixed}*?\n\nResponda *sim* ou me mande o e-mail de novo.`;
/** Mensagens do cliente, trocando o e-mail errado pelo que ele confirmou com "sim". */
export function clientTexts(messages: { direction: string; content?: string | null }[], clean: (t: string) => string): string[] {
  const out: string[] = []; let offered = "";
  for (const m of messages) {
    const text = clean(String(m.content || ""));
    if (m.direction === "out") { offered = text.match(/^Só para conferir o e-mail: .*? O certo seria \*(\S+@\S+?)\*\?/)?.[1] || (offered && !text ? offered : ""); continue; }
    out.push(offered && acceptsQuote(text) ? `${text} ${offered}` : text);
    offered = "";
  }
  return out;
}

/* ---------- Compra para empresa ---------- */
export const BUSINESS_ASK = "Um vendedor prepara a condição para empresa";
export function asksBusiness(text: string): boolean {
  const t = bare(text);
  if (/\b(?:nota|cnpj (?:de voces|da loja|da empresa de voces)|(?:qual|passa|manda) (?:o |seu )?cnpj|pedido|troca\w*|devol\w*|rastre\w*|boleto)\b/.test(t)) return false;
  if (/^(?:(?:e|eh|sim|isso|seria)\s)*(?:para|pra) (?:a |uma |minha |nossa )?empresa$/.test(t)) return true;
  return /\b(?:para|pra|de) (?:revenda|revender)\b|\b(?:sou|somos) (?:uma? )?(?:revend\w+|lojista|construtora|empresa|distribuidor\w*)\b|\b(?:no|por|preco de|venda|vendem|compra) atacado\b|\bpessoa juridica\b|\blicitacao\b|\b(?:comprar?|compra|cotacao|orcamento)\b.{0,30}\b(?:cnpj|(?:para|pra) (?:a |minha |nossa )?empresa)\b/.test(t);
}
export const businessText = `${BUSINESS_ASK}. 🤝\n\nPara adiantar, me mande numa mensagem só:\n• o CNPJ\n• os produtos e as quantidades\n• a cidade de entrega`;
/** Resposta ao pedido de dados da empresa. "wrong" = CNPJ com dígito errado. */
export function businessData(text: string): { cnpj: string | null; wrong: boolean } | null {
  const cnpj = extractCnpj(text), looks = /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/.test(text);
  return cnpj || looks || /\b\d{1,4}\s*(?:x\s|un|pe[cç]as?|[a-zà-ú]{4,})/i.test(text) ? { cnpj, wrong: looks && !cnpj } : null;
}
