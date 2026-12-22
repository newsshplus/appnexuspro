// Condição da loja, igual à do site: valor cheio do Magento em até 10x no cartão; esse valor menos 10% no Pix ou boleto.
// Aqui também ficam a conferência dos valores escritos pela IA, a voltagem e a comparação de produtos.
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bare = (t: unknown) => plain(t).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const cardPart = (total: number): string => `em até 10x de *${brl(r2(total / 10))}* no cartão`;
export const pixPart = (total: number): string => `*${brl(r2(total * 0.9))}* no Pix ou boleto (10% de desconto)`;
export const conditions = (total: number): string => `${cardPart(total)}, ou ${pixPart(total)}`;

/* ---------- Formas de pagamento ---------- */
const PAY_FILLER = /^(?:oi|ola|bom|boa|dia|tarde|noite|e|qual|quais|como|que|a|o|as|os|de|do|da|no|na|em|ate|por|pra|para|com|voces|vcs?|voce|loja|site|eu|se|formas?|condicoes|condicao|jeito|pagamentos?|pagar|pago|paga|aceitam?|aceita|tem|trabalham?|faz|fazem|da|dar|posso|pode|podem|consigo|consegue|parcelas?|parcelam?|parcelar|parcelado|parcelamento|dividir|dividem?|divide|quantas|quantos|vezes|x|cartao|cartoes|credito|pix|boleto|vista|avista|prazo|ou|so|tambem|sao|seria|fica|funciona|comprar|compra|compras|favor|isso|ele|ela|esse|essa|este|esta)$/;
/** "Quais as formas de pagamento?", "parcela em quantas vezes?", "aceita Pix?". Débito, pagar na entrega etc. seguem para a IA. */
export function asksPayment(text: string): boolean {
  const t = bare(text);
  if (!t || t.split(" ").some((w) => !PAY_FILLER.test(w))) return false;
  return /\b(?:formas?|condic\w+|jeito) (?:de |do )?pagamento\b|\bcomo (?:eu )?(?:posso |pode |faz pra |faco para )?pag(?:ar|o)\b|\b(?:aceitam?|tem|trabalham? com|pode|posso|da|consigo|fazem?|voces|vcs|loja)\b.*\b(?:cartao|cartoes|pix|boleto|parcel\w+|dividir|divide\w*)\b|\bquantas vezes\b|^(?:voces )?(?:parcelam?|dividem?|parcelado)$/.test(t);
}
export function paymentText(what: string, total: number | null): string {
  return total && total > 0
    ? `${what} fica em *${brl(r2(total))}* a prazo, ${conditions(total)}.\n\nO frete é calculado no site.\n\nQuer que eu siga com o pedido?`
    : "Você pode pagar assim, igual está no site:\n\n• *Cartão:* em até 10x, no valor a prazo do produto\n• *Pix ou boleto:* 10% de desconto sobre esse valor\n\nO frete é calculado no site.\n\nQual produto você quer ver?";
}

/* ---------- Conferência dos valores escritos pela IA ---------- */
type Priced = { sku: string; name: string; price: number | null; regularPrice?: number | null };
const MONEY = /R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/g;
const num = (s: string) => Number(/^\d{1,3}(?:\.\d{3})+/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", "."));
const amounts = (t: string) => [...t.matchAll(MONEY)].map((m) => num(m[1]));
const near = (list: number[], v: number) => list.some((x) => Math.abs(x - v) <= 0.011);
/**
 * Compara cada valor da resposta com o preço do Magento. Valor inventado, Pix com preço de cartão, parcela errada, mais de 10x
 * ou outro percentual de desconto: troca pelas condições certas. `reply` null = não sobrou resposta segura.
 * `known`: textos que já passaram por conferência (respostas da loja, mensagens enviadas).
 */
export function guardPrices(reply: string, o: { products: Priced[]; cart?: { quantity: number; unit_price?: number | null }[]; known?: string[] }): { reply: string | null; fixed: boolean } {
  const cart = o.cart || [], knownText = (o.known || []).join("\n"), known = amounts(knownText);
  const q = [...new Set([1, ...[...reply.matchAll(/\b(\d{1,3})\s*(?:x\b|un|p[eç]|dess|dest)/gi)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 100)])];
  const cartTotal = cart.length && cart.every((i) => Number(i.unit_price) > 0) ? cart.reduce((s, i) => s + Number(i.unit_price) * i.quantity, 0) : 0;
  const base = [...o.products.map((p) => Number(p.price)), ...cart.map((i) => Number(i.unit_price)), cartTotal].filter((n) => n > 0);
  const full = base.flatMap((b) => q.map((n) => r2(b * n))), pix = full.map((f) => r2(f * 0.9)), tenth = full.map((f) => r2(f / 10));
  const struck = o.products.map((p) => Number(p.regularPrice)).filter((n) => n > 0);
  const wrong = (s: string): boolean => {
    const p = plain(s), isPix = /\b(?:pix|boleto|a vista)\b/.test(p), isCard = /\b(?:cartao|a prazo|parcel\w*|\d{1,2} ?x)\b/.test(p);
    for (const m of p.matchAll(/(\d{1,2}(?:,\d+)?) ?% ?(?:de )?(?:desconto|off)|desconto de (\d{1,2}) ?%/g)) { const v = m[1] || m[2]; if (v !== "10" && !new RegExp(`\\b${v} ?%`).test(knownText)) return true; }
    for (const m of p.matchAll(/\b(?:ate|em|parcel\w*) (?:ate )?(\d{2}) ?(?:x|vezes)\b/g)) if (Number(m[1]) > 10 && !/\bnao\b/.test(p) && !new RegExp(`\\b${m[1]} ?x`).test(knownText)) return true;
    let rest = s;
    for (const m of s.matchAll(/(\d{1,2})\s*x\s*(?:de\s*)?(?:apenas\s*)?[*_]*R\$\s*([\d.,]*\d)/gi)) {
      const n = Number(m[1]), v = num(m[2]);
      if (!near(known, v) && !full.some((f) => n <= 10 && Math.abs(f - n * v) <= n * 0.01 + 0.001) && !near(full, v)) return true;
      rest = rest.replace(m[0], " ");
    }
    const list = amounts(rest);
    if (list.some((v) => ![full, pix, tenth, struck, known].some((set) => near(set, v)))) return true;
    if (isPix && !isCard && list.length && list.some((v) => near(full, v)) && !list.some((v) => near(pix, v))) return true;
    return isCard && !isPix && list.length > 0 && list.some((v) => near(pix, v)) && !list.some((v) => near(full, v) || near(tenth, v));
  };
  const lines = String(reply || "").split("\n").map((l) => l.split(/(?<=[.!?])\s+(?=[^\d\s])/));
  if (!lines.some((l) => l.some(wrong))) return { reply, fixed: false };
  const said = bare(reply), priced = o.products.filter((p) => Number(p.price) > 0);
  const cited = priced.filter((p) => new RegExp(`(^|[^A-Za-z0-9-])${p.sku.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9-])`, "i").test(reply) || said.includes(bare(p.name)));
  const about = (cited.length ? cited : priced.length === 1 ? priced : []).slice(0, 4);
  const HERE = "\u0000"; let placed = false;
  const kept = lines.map((l) => l.map((s) => {
    if (!(about.length ? amounts(s).length > 0 || wrong(s) : wrong(s))) return s;
    // Valor de frete, instalação ou conserto não é preço de produto: sai sem pôr outro no lugar.
    if (!about.length || placed || /\b(?:fretes?|entregas?|envio|instala\w*|montagem|conserto|manutencao|assistencia|taxa|aluguel|visita|mao de obra)\b/.test(plain(s))) return "";
    placed = true; return HERE;
  }).filter(Boolean).join(" ")).join("\n");
  const left = bare(kept.replace(HERE, " "));
  const block = about.map((p) => `${about.length > 1 || !left.includes(bare(p.name)) ? `*${p.name}* (SKU ${p.sku}): ` : ""}*${brl(r2(Number(p.price)))}* a prazo, ${conditions(Number(p.price))}.`).join("\n");
  const out = kept.replace(new RegExp(`[ \\t]*${HERE}[ \\t]*`), `\n${block}\n`).replace(/^[ \t]*[*•-][ \t]*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return { reply: placed || left.length >= 15 ? out : null, fixed: true };
}

/* ---------- Voltagem ---------- */
export const volts = (text: unknown): string[] => [...new Set([...plain(text).matchAll(/\b(110|127|220|380)\b|\b(110|115|120|127|220|230|240|380)\s*(?:v|volts?)\b/g)].map((m) => [m[0], m[1] || m[2]]).map((m) => (m[1] === "380" ? "380" : Number(m[1]) < 200 ? "110" : "220")))];
/** Voltagem única escrita no nome do produto. "" = bivolt, sem voltagem ou mais de uma. */
export function productVoltage(name: string): string {
  if (/\bbi\s*-?\s*volt|\btri\s*-?\s*volt/.test(plain(name))) return "";
  const v = [...new Set([...plain(name).matchAll(/\b(110|115|120|127|220|230|240|380)\s*(?:v|volts?)\b/g)].flatMap((m) => volts(`${m[1]}v`)))];
  return v.length === 1 ? v[0] : "";
}
/** Pergunta antes de pôr no carrinho um produto de voltagem única que o cliente não confirmou. null = pode seguir. */
export function voltageAsk(product: { sku: string; name: string }, quantity: number, clientSaid: string[], botSaid: string[]): string | null {
  const v = productVoltage(product.name);
  if (!v || botSaid.some((t) => t.includes(`(SKU ${product.sku}) é *`))) return null;
  const said = [...clientSaid].reverse().map((t) => volts(String(t).replace(/R\$\s*[\d.,]+|\b(?:110|220)\s*(?:mm|cm|kg|g|m|w|reais|unidades?|pe[cç]as?)\b/gi, " "))).find((x) => x.length) || [];
  if (said.length === 1 && said[0] === v) return null;
  const label = v === "110" ? "110V/127V" : `${v}V`, other = said.length === 1 ? ` e você falou em ${said[0] === "110" ? "110V/127V" : `${said[0]}V`}` : "";
  return `Só para não errar: ${product.name} (SKU ${product.sku}) é *${label}*${other}. Confira a voltagem da sua tomada.\n\nSe estiver certo, é só responder *sim*. Quer que eu coloque ${quantity} no seu carrinho?`;
}

/* ---------- Comparar produtos mostrados ---------- */
const ORDER = ["primeir", "segund", "terceir", "quart", "quint"];
/** "Qual a diferença entre o primeiro e o segundo?", "compara os dois". Posições dos produtos (até 3) ou null. */
export function comparedIndexes(text: string, total: number): number[] | null {
  const t = bare(text);
  if (total < 2 || t.split(" ").length > 16 || !/\b(?:diferenca|difere\w*|compar\w+|qual (?:e |eh )?(?:o |a )?melhor|qual (?:d[eo]les|delas|dos|das) .{0,20}|qual (?:voce |vc )?(?:indica|recomenda))\b/.test(t)) return null;
  const hits = new Set<number>();
  for (const m of t.matchAll(/\b(primeir|segund|terceir|quart|quint)[oa]\b/g)) hits.add(ORDER.indexOf(m[1]));
  for (const m of t.matchAll(/\b(?:o|a|do|da|pro|opcao) (\d)\b/g)) hits.add(Number(m[1]) - 1);
  if (/\bultim[oa]\b/.test(t)) hits.add(total - 1);
  if (hits.size) { const l = [...hits].sort((a, b) => a - b); return l.length >= 2 && l.every((i) => i >= 0 && i < total) ? l.slice(0, 3) : null; }
  if (/\b(?:d?[oa]s|entre) (?:os |as )?(?:dois|duas|2)\b/.test(t)) return total === 2 ? [0, 1] : null;
  return /\b(?:eles|elas|deles|delas|(?:os|as|dos|das) (?:tres|3))\b/.test(t) || /^(?:e )?qual (?:e |eh )?(?:a diferenca|o melhor|a melhor|(?:voce |vc )?(?:indica|recomenda))$/.test(t) ? Array.from({ length: Math.min(total, 3) }, (_x, i) => i) : null;
}
