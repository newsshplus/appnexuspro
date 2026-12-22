// Regras puras sobre o produto que já está na conversa: mais barato, estoque, foto ou link, voltagem e "quero os dois".
import { conditions, productVoltage, volts } from "./bot-price.ts";
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bare = (t: unknown) => plain(t).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
type Item = { sku: string; name: string; price: number | null };
/** Só palavras de ligação além do pedido: se citou outro produto ou assunto, segue para o catálogo e a IA. */
const FILL = /^(?:oi|ola|bom|boa|dia|tarde|noite|e|eh|mas|ah|entao|a|o|as|os|um|uma|uns|umas|de|do|da|dos|das|no|na|em|para|pra|por|pro|que|esse|essa|esses|essas|este|esta|isso|dele|dela|desse|dessa|deste|desta|nesse|nessa|voces|vcs?|voce|tem|teem|teria|tens|existe|ha|eu|me|mim|quero|queria|gostaria|preciso|pode|poderia|consegue|ver|ai|ainda|agora|hoje|mesmo|ja|so|algum|alguma|outro|outra|outros|outras|opcao|opcoes|modelo|modelos|produto|item|tipo|coisa|algo|favor|obrigad[oa]|se|com|ele|ela|achei|muito|ta|esta)$/;
const only = (t: string, max: number) => { const w = t.split(" ").filter(Boolean); return w.length <= max && w.every((x) => FILL.test(x)); };

/* ---------- "Tem mais barato?" ---------- */
export const NO_CHEAPER = "Não localizei agora outro do mesmo tipo mais em conta em estoque";
export function asksCheaper(text: string): boolean {
  const t = bare(text), hit = /\b(?:mais (?:barat[oa]s?|em conta|economic[oa]s?|simples)|(?:de )?menor (?:preco|valor)|(?:ta|esta|e|eh|achei|muito) (?:muito |meio |um pouco )?car[oa])\b/;
  return hit.test(t) && !/\b(?:faz|fazem|fazer|deixa|sai|desconto|frete|entrega|site|concorrente|outra loja)\b/.test(t) && only(t.replace(hit, " ").replace(/\s+/g, " ").trim(), 9);
}
/** Do mesmo tipo e voltagem, mais em conta, sem descer para acessório. Mais próximos do preço original primeiro. */
export function cheaperThan<T extends Item & { inStock: boolean | null }>(base: Item, found: T[]): T[] {
  const volt = productVoltage(base.name), type = plain(base.name).split(/\s+/)[0], top = Number(base.price);
  return found.filter((p) => p.sku !== base.sku && p.inStock === true && Number(p.price) > 0 && p.price! < top && p.price! >= top * 0.25
    && plain(p.name).split(/\s+/)[0] === type && (!volt || !productVoltage(p.name) || productVoltage(p.name) === volt)).sort((a, b) => b.price! - a.price!).slice(0, 3);
}
export function cheaperText(base: Item, list: Item[]): string {
  const line = (p: Item) => `*${p.name}* (SKU ${p.sku})\n${brl(p.price!)} a prazo, ${conditions(p.price!)}`;
  if (!list.length) return `${NO_CHEAPER}. 😕\n\n${base.name} (SKU ${base.sku}) fica ${conditions(base.price!)}.\n\nQuer que eu coloque 1 no seu carrinho?`;
  return list.length === 1 ? `Tem sim, esta opção sai mais em conta:\n\n${line(list[0])}\n\nQuer que eu coloque 1 no seu carrinho?` : `Tem sim, estas opções saem mais em conta:\n\n${list.map((p) => `• ${line(p)}`).join("\n\n")}\n\nQual delas você prefere?`;
}

/* ---------- "Quanto custa?" ---------- */
/** `freight`: na mesma pergunta quis saber do frete. */
export function asksPrice(text: string): { freight: boolean } | null {
  const t = bare(text), hit = /\b(?:quanto (?:custa|e|eh|ta|esta|sai|fica|vale)|(?:qual (?:e )?(?:o )?)?(?:valor|preco)|quanto)\b/;
  if (!hit.test(t) || /\b(?:menor|total|mais|tudo|pedido|minimo|carrinho)\b/.test(t)) return null;
  // "Valor do frete", "quanto fica o frete": é só o frete.
  if (/\b(?:valor|preco|quanto(?: \w+)?) (?:do |de |o |da )?(?:frete|entrega)\b/.test(t) || /\bfrete (?:e |eh |fica |custa |sai )?(?:quanto|qual)\b/.test(t)) return null;
  const freight = /\bfrete\b/.test(t);
  return only(t.replace(hit, " ").replace(/\b(?:frete|com|valor|preco|quanto|custa|fica|sai|ele|ela|produto|saber|me|passa|diz|manda)\b/g, " ").replace(/\s+/g, " ").trim(), 7) ? { freight } : null;
}
export const priceText = (p: Item, freight: boolean): string => `${p.name} (SKU ${p.sku}) está por *${brl(p.price!)}* a prazo, ${conditions(p.price!)}.${freight ? "\n\nO valor do frete e o prazo aparecem no site quando você informa o CEP. 🚚" : ""}\n\nQuer que eu coloque 1 no seu carrinho?`;

/* ---------- "Tem um mais potente?", "tem outro modelo?" ---------- */
export function asksBetter(text: string): "power" | "other" | null {
  const t = bare(text), power = /\b(?:mais (?:potentes?|fortes?|robust[oa]s?|profissiona(?:l|is)|complet[oa]s?)|(?:tem|teria) (?:um |uma )?(?:melhor|superior))\b/, other = /\b(?:outr[oa]s? (?:modelos?|opc(?:ao|oes)|marcas?)|mais (?:modelos|opcoes)|quais (?:os )?(?:modelos|opcoes))\b/;
  const hit = power.test(t) ? power : other.test(t) ? other : null;
  return hit && only(t.replace(hit, " ").replace(/\s+/g, " ").trim(), 7) ? (hit === power ? "power" : "other") : null;
}
const watts = (p: { name: string; details?: string }): number | null => {
  const m = plain(p.name).match(/\b(\d{2,5}) ?w\b/) || plain(value(p.details, 3) || "").match(/\b(\d{2,5}) ?w/);
  return m ? Number(m[1]) : null;
};
/** Mesmo tipo e voltagem. "power": só o que tem potência maior escrita no site. */
export function betterThan<T extends Item & { inStock: boolean | null; details?: string }>(base: T, found: T[], kind: "power" | "other"): T[] {
  const volt = productVoltage(base.name), type = plain(base.name).split(/\s+/)[0], top = watts(base);
  if (kind === "power" && !top) return [];
  return found.filter((p) => p.sku !== base.sku && p.inStock === true && Number(p.price) > 0 && plain(p.name).split(/\s+/)[0] === type
    && (!volt || !productVoltage(p.name) || productVoltage(p.name) === volt) && (kind === "other" || (watts(p) || 0) > top!)).slice(0, 3);
}
export function betterText<T extends Item & { details?: string }>(base: T, list: T[], kind: "power" | "other"): string {
  const w = (p: T) => (kind === "power" ? ` com ${watts(p)} W` : "");
  return `${kind === "power" ? `Tem sim! ${base.name} tem ${watts(base)} W. Com mais potência:` : "Tem sim, estas são outras opções do mesmo tipo:"}\n\n${list.map((p) => `• *${p.name}*${w(p)} (SKU ${p.sku})\n${brl(p.price!)} a prazo, ${conditions(p.price!)}`).join("\n\n")}\n\n${list.length === 1 ? "Quer que eu coloque 1 no seu carrinho?" : "Qual delas você prefere?"}`;
}

/* ---------- Duas perguntas numa mensagem só ---------- */
/** "Tem em estoque e qual a garantia?" → cada parte precisa ser uma pergunta conhecida; senão a IA responde o conjunto. */
export function askedParts(text: string): string[] | null {
  const parts = String(text || "").split(/[?,;\n]+|\s+e\s+(?=(?:qual|quais|quanto|quantos|tem|o que|que|vem|a|o|se)\b)/i).map((x) => x.trim()).filter((x) => bare(x));
  if (parts.length < 2 || parts.length > 4) return null;
  return parts.every((x) => (asksStock(x) && !asksStock(x)!.quantity) || asksSpec(x) !== null || asksPrice(x) || asksWhichVoltage(x)) ? parts : null;
}
/** null = alguma resposta não está no site. */
export function partsText(p: Item & { inStock: boolean | null; details?: string }, parts: string[]): string | null {
  const out: string[] = [];
  let offer = p.inStock === true;
  for (const x of parts) {
    const at = asksSpec(x);
    if (asksStock(x)) out.push(p.inStock ? "Está em estoque ✅" : "Está sem estoque no momento");
    else if (at !== null) { const full = specText(p, at); if (!full) return null; const [head, ...body] = full.split("\n\n").slice(1, -1).join("\n").replace(", conforme o site", "").split("\n"); out.push(body.length > 1 ? [head, ...body].join("\n") : body[0].includes(":") ? body[0] : `${head} ${body[0]}`); }
    else if (asksPrice(x)) out.push(`${brl(p.price!)} a prazo, ${conditions(p.price!)}`);
    else { const v = productVoltage(p.name); if (!v) return null; out.push(`Voltagem: ${v}`); }
  }
  if (!p.inStock) offer = false;
  return `Sobre *${p.name}* (SKU ${p.sku}):\n\n${[...new Set(out)].map((l) => (l.includes("\n") ? l : `• ${l}`)).join("\n")}\n\n${offer ? "Quer que eu coloque 1 no seu carrinho?" : "Quer que eu procure uma opção parecida?"}`;
}

/* ---------- "Tem em estoque?" ---------- */
export function asksStock(text: string): { quantity: number | null } | null {
  const t = bare(text);
  if (/\b(?:pedido|(?<!pronta )entrega\w*|loja fisica|retirar|quando|chega\w*)\b/.test(t)) return null;
  const hit = /\b(?:(?:em|no) estoque|estoque|disponive(?:l|is)|disponibilidade|(?:a )?pronta entrega|quant[oa]s (?:unidades |pecas )?(?:voces |vcs )?(?:tem|ha|restam|sobraram))\b/;
  const n = t.match(/\b(\d{1,3}) ?(?:unidades?|unids?|unds?|un|pecas?|pcs)?\b/), units = /\b\d{1,3} ?(?:unidades?|unids?|unds?|pecas?|pcs)\b/.test(t) && /\btem\b/.test(t);
  if (!hit.test(t) && !units) return null;
  const rest = t.replace(hit, " ").replace(n?.[0] || " ", " ").replace(/\b(?:unidades?|pecas?)\b/g, " ").replace(/\s+/g, " ").trim();
  return only(rest, 8) ? { quantity: n ? Number(n[1]) || null : null } : null;
}
/** Nunca mostra a quantidade guardada, só confirma a pedida. */
export function stockText(p: Item, quantity: number | null): string {
  return `Temos sim${quantity && quantity > 1 ? `, dá para atender ${quantity} unidades` : ", está em estoque"}: ${p.name} (SKU ${p.sku}).\n\n${quantity && quantity > 1 ? `As ${quantity} ficam por *${brl(Math.round(p.price! * quantity * 100) / 100)}* a prazo, ${conditions(p.price! * quantity)}` : `Está por *${brl(p.price!)}* a prazo, ${conditions(p.price!)}`}.\n\nQuer que eu coloque ${quantity || 1} no seu carrinho?`;
}

/* ---------- Foto e link ---------- */
export function asksPhoto(text: string): boolean {
  const t = bare(text), hit = /\b(?:(?:manda|mande|mandar|envia|envie|enviar|mostra|mostrar|passa|passar) )?(?:mais )?(?:a |o |as |os |uma |um )?(?:fotos?|imagem|imagens|link)(?: (?:do|da|no|desse|dessa|deste) (?:site|produto|loja))?\b/;
  return hit.test(t) && !/\b(?:pag\w*|pedido|boleto|pix|carrinho|compra|rastre\w*|nota|nao|abr\w*|vou|posso|mandei|enviei|minha|meu|segue|de novo|novamente)\b/.test(t) && only(t.replace(hit, " ").replace(/\s+/g, " ").trim(), 8);
}
export const photoText = (p: Item, link: string, sent: boolean): string => `${sent ? "Aqui está! 😊 As outras fotos e os detalhes estão na página" : "Aqui está o link com as fotos e os detalhes"}: ${p.name} (SKU ${p.sku})\n${link}\n\nQuer que eu coloque 1 no seu carrinho?`;

/* ---------- Voltagem do produto ---------- */
export function asksWhichVoltage(text: string): boolean {
  const t = bare(text), hit = /\b(?:bi ?volt|voltagem|quantos volts|(?:110|127) ?v? ou (?:e )?220 ?v?|220 ?v? ou (?:e )?(?:110|127) ?v?|qual (?:e |eh )?a tensao|(?:funciona|liga|serve|ligar|usar|pega) (?:em|no|na|com) (?:tomada )?(?:de )?(?:110|127|220) ?v?)\b/;
  return hit.test(t) && only(t.replace(hit, " ").replace(/\b(?:qual|quais|posso|funciona|liga|ligar|volts?|v|110|127|220)\b/g, " ").replace(/\s+/g, " ").trim(), 7);
}
/** Só o que está escrito no nome do produto. null = o nome não diz, a IA responde pela descrição. */
export function voltageText(p: Item, text = ""): string | null {
  const v = productVoltage(p.name), outlet = volts(text), mine = outlet.length === 1 ? outlet[0] : "", say = (x: string) => (x === "110" ? "110V/127V" : `${x}V`);
  // "Posso ligar no 220?": sim ou não, com o risco dito.
  if (v && mine && v !== mine) return `Não: ${p.name} (SKU ${p.sku}) é *${say(v)}* e não deve ser ligada em ${say(mine)}. ⚠️\n\nEscreva *tem em ${mine === "110" ? "127" : mine}V?* que eu procuro a versão certa.`;
  if (v && mine) return `Sim! ${p.name} (SKU ${p.sku}) é *${say(v)}*, certo para a sua tomada.\n\nQuer que eu coloque 1 no seu carrinho?`;
  if (v) return `${p.name} (SKU ${p.sku}) é *${v === "110" ? "110V/127V" : `${v}V`}*.\n\nSe a sua tomada for de outra voltagem, me diga qual que eu procuro.\n\nQuer que eu coloque 1 no seu carrinho?`;
  return /\bbi\s*-?\s*volt/.test(plain(p.name)) ? `${p.name} (SKU ${p.sku}) é *bivolt*: funciona em 110V/127V e em 220V.\n\nQuer que eu coloque 1 no seu carrinho?` : null;
}

/* ---------- Ficha técnica: só o que está escrito no Magento ---------- */
const SPECS: [string, RegExp, RegExp, boolean][] = [
  ["Peso", /\b(?:qual (?:e )?o peso|peso|pesa)\b/, /\bpeso\b|\bpesa\b/, true],
  ["Garantia", /\b(?:quanto tempo de garantia|garantia)\b/, /\bgarantia\b/, true],
  ["O que acompanha", /\b(?:(?:vem|acompanha|inclui|tem) (?:junto|incluso|na caixa|no kit)|que (?:vem|acompanha|inclui)(?: junto| na caixa| com el[ea])?|(?:itens|acessorios) inclus[oa]s)\b/, /\b(?:acompanha\w*|itens inclusos|inclui|incluso|conteudo da (?:embalagem|caixa))\b/, false],
  ["Potência", /\b(?:potencia|quantos (?:watts|w))\b/, /\bpotencia\b/, true],
  ["Rotação", /\b(?:rotacao|rotacoes|quantos rpm|rpm)\b/, /\b(?:rotac\w+|rpm)\b/, true],
  ["Medidas", /\b(?:medidas?|dimensoes|dimensao|tamanho)\b/, /\b(?:medidas?|dimens\w+)\b/, true],
];
export function asksSpec(text: string): number | null {
  const t = bare(text), at = SPECS.findIndex(([, ask]) => ask.test(t));
  return at >= 0 && !/\b(?:cobre|cobrir|acionar|usar|defeito|venceu|frete|outr[oa])\b/.test(t) && only(t.replace(SPECS[at][1], " ").replace(/\b(?:qual|quais|quanto|quantos|quantas|tempo|vem|junto|ele|ela|produto|maquina|sao)\b/g, " ").replace(/\s+/g, " ").trim(), 6) ? at : null;
}
/* ---------- "Qual a diferença?" e "trabalha com Makita?" ---------- */
export const asksDifference = (text: string): boolean => /\b(?:diferenca|compar\w+)\b/.test(bare(text));
const value = (details: string | undefined, at: number): string | null => {
  const line = String(details || "").split("\n").find((l) => SPECS[at][2].test(bare(l)) && /\d/.test(l) && l.length <= 90);
  return line ? line.replace(/^[^:]{0,40}:\s*/, "").trim() : null;
};
/** Lado a lado, só com dados do site. null = as descrições não trazem nada para comparar. */
export function differenceText(list: (Item & { inStock?: boolean | null; details?: string })[]): string | null {
  let facts = 0;
  const blocks = list.map((p, i) => {
    const rows = [3, 4, 0, 5, 1].map((at) => [SPECS[at][0], value(p.details, at)] as const).filter((r) => r[1]), volt = productVoltage(p.name);
    facts += rows.length;
    return `*${i + 1}. ${p.name}* (SKU ${p.sku})\n• ${brl(p.price!)} a prazo, ${conditions(p.price!)}${volt ? `\n• Voltagem: ${volt}` : ""}${rows.map((r) => `\n• ${r[0]}: ${r[1]}`).join("")}${p.inStock === false ? "\n• Sem estoque no momento" : ""}`;
  });
  return facts >= list.length * 2 ? `Comparei pelo que está no site:\n\n${blocks.join("\n\n")}\n\nPara qual uso você precisa? Assim te digo qual combina mais.` : null;
}
const BRANDS = ["makita", "bosch", "dewalt", "stanley", "black decker", "skil", "einhell", "vonder", "tramontina", "gedore", "milwaukee", "metabo", "hikoki", "hitachi", "stihl", "husqvarna", "karcher", "wap", "toyama", "branco", "schulz", "chiaperini", "motomil", "vulcan", "nagano", "buffalo", "worker", "mondial", "philco", "electrolux", "norton", "irwin", "starrett", "belzer", "robust", "beta", "sata", "wurth", "lynus", "esab", "boxer", "ingco", "tekna", "garthen", "intech", "hammer", "dremel", "ryobi", "festool", "hilti"];
/** Marca perguntada sozinha ("vocês têm Bosch?"). Com o tipo do produto junto, a busca normal resolve. */
export function asksBrand(text: string): string | null {
  const t = bare(text).replace("black and decker", "black decker").replace("de walt", "dewalt"), brand = BRANDS.find((b) => new RegExp(`\\b${b}\\b`).test(t));
  if (!brand || !/\b(?:trabalha\w*|vende\w*|tem|teem|possu\w+|marca|linha)\b/.test(t)) return null;
  return only(t.replace(brand, " ").replace(/\b(?:trabalha\w*|vende\w*|possu\w+|marca|linha|produtos?|ferramentas?|algum|alguma|coisa|equipamentos?)\b/g, " ").replace(/\s+/g, " ").trim(), 6) ? brand : null;
}
export function brandText(brand: string, list: Item[]): string {
  const name = brand === "black decker" ? "Black+Decker" : brand === "dewalt" ? "DeWalt" : brand[0].toUpperCase() + brand.slice(1);
  return list.length ? `Temos sim! Alguns produtos ${name} em estoque:\n\n${list.map((p) => `• *${p.name}* (SKU ${p.sku})\n${brl(p.price!)} a prazo, ${conditions(p.price!)}`).join("\n\n")}\n\nQual tipo de produto ${name} você procura?` : `Não localizei agora produtos ${name} em estoque. 😕\n\nMe diga qual produto você precisa que eu procuro opções de outras marcas.`;
}
/** null = não está na descrição: segue para a IA, que não inventa. */
export function specText(p: { sku: string; name: string; details?: string }, at: number): string | null {
  const [label, , find, number] = SPECS[at], lines = String(p.details || "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    if (!find.test(bare(lines[i]))) continue;
    // Título sozinho ("Itens inclusos:"): a informação está nas linhas seguintes.
    const title = bare(lines[i]).split(" ").length <= 5 && (/:$/.test(lines[i]) || (!/\d/.test(lines[i]) && !/:/.test(lines[i])));
    const next: string[] = [];
    if (title) for (const l of lines.slice(i + 1, i + (number ? 2 : 9))) { if (/:$/.test(l) || l.length > 120) break; next.push(l); }
    const body = title ? next.map((l) => (number ? l : `• ${l.replace(/^[-•*]\s*/, "")}`)).join("\n") : lines[i].split(/(?<=[.!?])\s+(?=[^\d\s])/).filter((s) => find.test(bare(s))).join(" ");
    if (!body || body.length > 500 || (number && !/\d/.test(body))) continue;
    return `*${p.name}* (SKU ${p.sku})\n\n${label}, conforme o site:\n${body}\n\nFicou alguma dúvida?`;
  }
  return null;
}

/* ---------- "Vem com maleta?", "qual o código?" ---------- */
export function asksIncluded(text: string): string | null {
  const m = bare(text).match(/^(?:(?:e|ela|ele|essa|esse|ja|a|o|furadeira|parafusadeira|maquina|kit)\s)*(?:vem|acompanha|inclui)(?: (?:com|junto|a|o|as|os|uma?|ja|incluso))* (maletas?|baterias?|carregador(?:es)?|brocas?|discos?|chaves?|bits?|pontas?|mangueiras?|bicos?|laminas?|bolsa|suporte|mandril|cabo|manual|oculos|luvas?)(?: (?:junto|inclus[oa]s?|na caixa|tambem))*$/);
  return m ? m[1].replace(/(?:es|s)$/, "") : null;
}
/** Só responde "sim", e só quando a lista de itens do site cita. Fora da lista não quer dizer que não vem: segue para a IA. */
export function includedText(p: Item & { details?: string }, noun: string): string | null {
  const list = specText(p, 2)?.split("\n\n").slice(1, -1).join("\n").split("\n").slice(1) || [];
  const line = list.find((l) => new RegExp(`\\b${noun}`).test(bare(l)) && !/\b(?:nao|sem|vendid\w*|opciona(?:l|is))\b/.test(bare(l)));
  return line ? `Sim, acompanha! ✅ No site consta: ${line.replace(/^•\s*/, "").slice(0, 200)}\n\nQuer que eu coloque 1 no seu carrinho?` : null;
}
export const asksCode = (text: string): boolean => /^(?:(?:e|me|passa|manda|diz|qual|o|a|e|eh|tem|numero|do|da)\s)*(?:sku|codigo|referencia|ref)(?: (?:do|da|de|dele|dela|desse|dessa|produto|item|loja|no|site))*$/.test(bare(text));

/* ---------- "Serve pra concreto?" ---------- */
const USES = "concreto|madeiras?|metal|metais|aco|ferro|aluminio|tijolos?|alvenaria|paredes?|pisos?|azulejos?|porcelanato|marmore|granito|vidro|plastico|drywall|gesso|pvc";
export function asksUse(text: string): string | null {
  const m = bare(text).match(new RegExp(`^(?:(?:e|ela|ele|essa|esse|isso|a|o|furadeira|serra|maquina|broca|disco)\\s)*(?:(?:serve|funciona|presta|da|e boa?|e bom|pode usar|posso usar)(?: (?:para|pra|em|no|na|com))?|fura|corta|parafusa|aguenta|lixa)(?: (?:furar|cortar|lixar|parafusar|usar|perfurar|trabalhar com|em|no|na|parede de|parede|tambem))* (${USES})(?: (?:tambem|bem|de boa|facil|dura?o?))*$`)) || bare(text).match(/^(?:(?:e|ela|ele|essa|esse|a|o)\s)*(?:serve|aguenta|e (?:para|pra)|e boa (?:para|pra)|e bom (?:para|pra)|para|pra)(?: (?:o|para|pra))* uso (profissional|industrial|domestico|residencial)$/);
  return m ? m[1].replace(/s$/, "") : null;
}
/** Só afirma quando o site afirma; sem menção (ou com ressalva) segue para a IA. */
export function usageText(p: Item & { details?: string }, use: string): string | null {
  const word = new RegExp(`\\b${use}(?:s|es)?\\b`), no = /\b(?:nao|exceto|sem|evite|apenas|somente|exclusiv\w*|opciona(?:l|is)|vendid\w*)\b/;
  const lines = [p.name, ...String(p.details || "").split(/\n|[;•]|\.\s/)].map((l) => l.trim()).filter((l) => word.test(bare(l)));
  if (!lines.length || lines.some((l) => no.test(bare(l)))) return null;
  return `Sim! O site indica para ${p.name} (SKU ${p.sku}): ${lines[0].slice(0, 200)}\n\nQuer que eu coloque 1 no seu carrinho?`;
}

/* ---------- Escolha entre as opções mostradas: "a segunda", "a de 180", "a bosch", "a mais barata" ---------- */
const WANT = "(?:(?:quero|queria|prefiro|gostei|vou querer|vou levar|levo|pode ser|entao|sim|me ve|manda|qual|e|eh|seria|dessas|delas|deles|desses)\\s)*";
type Pick = { index?: number; end?: "low" | "high"; price?: number; word?: string };
export function picksOne(text: string, total: number): Pick | null {
  const t = bare(text), only1 = (r: string) => t.match(new RegExp(`^${WANT}${r}(?: (?:mesmo|entao|por favor|delas|deles|dessas|desses|opcao|modelo|item|produto))*$`));
  if (total < 2 || !t || t.split(" ").length > 8) return null;
  const nth = only1("d?(?:o|a|esse|essa|opcao|numero|a opcao|o numero|a numero|o modelo) (primeir|segund|terceir|quart|quint)[oa]") || only1("(primeir|terceir)[oa]");
  const n = nth ? ["primeir", "segund", "terceir", "quart", "quint"].indexOf(nth[1]) : Number(only1("(?:a |o )?(?:opcao|numero|modelo) (\\d)")?.[1] || 0) - 1;
  if (n >= 0) return n < total ? { index: n } : null;
  const end = only1("(?:o|a) (?:que (?:e|eh|sai|fica) )?mais (barat[oa]|em conta|car[oa])");
  if (end) return { end: end[1].startsWith("car") ? "high" : "low" };
  const price = only1("d?(?:o|a|esse|essa) de (?:r )?(\\d{2,5})(?: reais)?");
  if (price) return { price: Number(price[1]) };
  const word = only1("d?(?:o|a|esse|essa) (?:da |do )?([a-z]{4,20})")?.[1];
  return word && !/^(?:vista|prazo|venda|loja|site|outr[oa]|mesm[oa]|gente|melhor|maior|menor|segunda|terca|quarta|quinta|sexta|frete|prec?o|valor|link|foto|pix|boleto|cartao|que|carrinho|pedido|seguinte|ultim[oa]|dois|duas)$/.test(word) ? { word } : null;
}
export function pickedFrom<T extends { name: string; price: number | null }>(list: T[], pick: Pick): T | null {
  if (pick.index !== undefined) return list[pick.index] || null;
  if (list.some((p) => !p.price)) return null;
  if (pick.end) { const by = [...list].sort((a, b) => a.price! - b.price!); if (pick.end === "high") by.reverse(); return by[0].price === by[1].price ? null : by[0]; }
  // "A de 220" pode ser voltagem: só vale como preço se o número não estiver no nome.
  const hits = pick.word ? list.filter((p) => new RegExp(`\\b${pick.word}\\b`).test(bare(p.name)))
    : list.some((p) => new RegExp(`\\b${pick.price}`).test(bare(p.name))) ? [] : list.filter((p) => [p.price!, p.price! * 0.9].some((v) => Math.abs(v - pick.price!) < 1));
  return hits.length === 1 ? hits[0] : null;
}

/* ---------- Produto sem estoque: "quando volta?", "tem parecido?" ---------- */
export function asksRestock(text: string): "date" | "similar" | null {
  const t = bare(text);
  if (t.split(" ").length > 10) return null;
  if (/\b(?:parecid[oa]s?|similar(?:es)?|equivalente|semelhante|outra opcao|no lugar)\b/.test(t)) return "similar";
  return /\b(?:quando (?:volta|chega|vai (?:ter|chegar|voltar)|tera|repoe|repoem)|previsao|(?:encomenda|encomendar|reposicao|repor)|vai (?:chegar|voltar|ter) (?:mais|de novo|quando)|demora (?:muito )?(?:para|pra) (?:chegar|voltar))\b/.test(t) ? "date" : null;
}
export const restockText = (p: Item, notice: boolean): string => `${p.name} (SKU ${p.sku}) está sem estoque e eu não tenho uma data confirmada para voltar, então prefiro não prometer.\n\n${notice ? "Escreva *me avisa* que eu te chamo assim que chegar, ou *tem parecido* que eu mostro outra opção." : "Se quiser, eu procuro uma opção parecida."}`;

/* ---------- "Vou levar 2" ---------- */
/** Compra do produto que acabou de ser mostrado. "Quero" sozinho não basta: pode ser resposta a outra pergunta. */
export function buysNow(text: string): number | null {
  const t = bare(text);
  if (/\?/.test(text) || t.split(" ").length > 11 || /\b(?:nao|outr[oa]s?|os|as|saber|ver|mas|desconto|foto|link|mais)\b|\b[oa] \d\b/.test(t)) return null;
  const buy = /\b(?:vou (?:levar|querer|comprar|ficar com)|levo|fico com|quero (?:comprar|levar)|(?:coloca|colocar|bota|adiciona|poe|separa|separar)|me ve|quero)\b/;
  if (!buy.test(t)) return null;
  const n = t.match(/\b(\d{1,3}|uma?|duas|dois|tres|quatro|cinco) ?(?:unidades?|unids?|unds?|un|pecas?|pcs)?\b/), rest = t.replace(buy, " ").replace(n?.[0] || " ", " ").replace(/\b(?:carrinho|comprar|levar|sim|unidades?|entao)\b/g, " ").replace(/\s+/g, " ").trim();
  const clear = !!n || /\b(?:ess[ea]|est[ea]|ele|ela|carrinho|levar|levo|comprar|querer|fico|ficar)\b/.test(t);
  if (!clear || !only(rest, 6)) return null;
  const q = n ? ({ um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5 } as Record<string, number>)[n[1]] || Number(n[1]) : 1;
  return q >= 1 && q <= 100 ? q : null;
}

/* ---------- "Quero os dois" ---------- */
const ORDER = ["primeir", "segund", "terceir", "quart", "quint"];
/** Posições quando o cliente quer mais de um dos produtos mostrados. */
export function pickedMany(text: string, total: number): number[] | null {
  const t = bare(text);
  if (total < 2 || /\?/.test(text) || t.split(" ").length > 12 || /\b(?:nao|diferenca|compar\w*|entre|ver|saber|melhor|foto\w*|link\w*|desconto|mas|ou|dia|feira|reais|unidades?|pecas|cada|preco|valor)\b/.test(t)) return null;
  if (!/\b(?:quero|vou (?:querer|levar|ficar)|levo|fico com|coloca|colocar|bota|adiciona|separa|pode (?:ser|colocar|separar)|me ve)\b/.test(t) && !/^(?:os|as) (?:dois|duas|tres|2|3)$/.test(t)) return null;
  const all = t.match(/\b(?:os|as) (dois|duas|2|tres|3)\b/)?.[1];
  if (all) { const n = /^(?:dois|duas|2)$/.test(all) ? 2 : 3; return n === total && !/primeir|ultim/.test(t) ? Array.from({ length: n }, (_x, i) => i) : null; }
  const hits = new Set<number>();
  for (const m of t.matchAll(/\b(primeir|segund|terceir|quart|quint)[oa]\b/g)) hits.add(ORDER.indexOf(m[1]));
  if (/\bultim[oa]\b/.test(t)) hits.add(total - 1);
  const l = [...hits].sort((a, b) => a - b);
  return l.length >= 2 && l.every((i) => i < total) ? l : null;
}
/** SKUs citados numa fala do robô com várias opções; carrinho e orçamento não contam. */
export function shownSkus(text: unknown): string[] {
  const t = String(text ?? "");
  return /carrinho:|Orçamento da sua lista|Sua última compra/.test(t) ? [] : [...new Set([...t.matchAll(/\(SKU ([^()]+)\)/g)].map((m) => m[1].trim()))].slice(0, 5);
}
/** Itens de voltagem única que entraram juntos: avisa sem travar a compra. */
export function voltageNote(items: { sku: string; name: string }[], picked: string[]): string {
  const l = items.filter((i) => picked.includes(i.sku) && productVoltage(i.name)).map((i) => `${i.name} é ${productVoltage(i.name) === "110" ? "110V/127V" : `${productVoltage(i.name)}V`}`);
  return l.length ? `Confira a voltagem: ${l.join("; ")}.\n\n` : "";
}
