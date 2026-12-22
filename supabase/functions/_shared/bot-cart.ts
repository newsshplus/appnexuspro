// Regras puras: mudança direta no carrinho, "me avisa quando chegar", horário da equipe e resposta quando a IA está fora do ar.
import { conditions } from "./bot-price.ts";
import type { Hours } from "./bot-knowledge.ts";
import type { CartItem } from "./chatbot-flow.ts";
import { stemWord } from "./whatsapp-magento-catalog.ts";
const plain = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bare = (t: unknown) => plain(t).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/* ---------- "Tira a broca", "mais uma", "muda para 3" ---------- */
const NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
const FILL = /^(?:a|o|as|os|de|do|da|dos|das|no|na|em|para|pra|por|favor|e|so|somente|apenas|unidades?|unds?|un|pecas?|pcs|quantidade|carrinho|meu|esse|essa|este|esta|isso|item|produto|pode|quero|mim|entao|ai|sim|obrigad[oa]|coloca|colocar|bota|adiciona|poe|mais|x)$/;
/** Quantidade final do item (0 = tirar). null = não é mudança clara: segue para a IA. `aboutCart`: a última fala do robô mostrava o carrinho. */
export function cartEdit(text: string, items: CartItem[], aboutCart: boolean): { sku: string; quantity: number } | null {
  let t = bare(text);
  if (!items.length || /\?/.test(text) || t.split(" ").length > 12 || /\b(?:nao|desconto|vez|depois|tudo|todos|pedido|endereco)\b/.test(t)) return null;
  const verb = t.match(/^(?:(?:pode|quero|por favor|sim|entao|na verdade|ah) )*(tira|tirar|tire|remove|remover|remova|retira|retirar|retire|exclui|excluir|muda|mudar|mude|altera|alterar|altere|deixa|deixar|deixe|corrige|corrigir|aumenta|aumentar|diminui|diminuir|mais|(?:coloca|colocar|bota|adiciona|poe) mais)\b/)?.[1];
  if (!verb) return null;
  const kind = /^(?:tir|rem|ret|exc)/.test(verb) ? "less" : /mais$/.test(verb) ? "more" : "set";
  t = t.slice(t.indexOf(verb) + verb.length).trim();
  if (kind === "less" && /\bmais\b/.test(t)) return null;
  const numbers: number[] = [], words: string[] = [];
  for (const w of t.split(" ").filter(Boolean)) {
    if (/^\d{1,3}$/.test(w) || (NUM[w] && !words.length)) numbers.push(Number(w) || NUM[w]); else if (!FILL.test(w)) words.push(w);
  }
  if (numbers.length > 1) return null;
  const n = numbers[0];
  const hits = words.length ? items.filter((i) => { const name = plain(`${i.name} ${i.sku}`); return words.every((w) => name.includes(stemWord(w))); }) : aboutCart && items.length === 1 ? items : [];
  if (hits.length !== 1) return null;
  const item = hits[0], now = Number(item.quantity) || 0;
  if (kind === "less") {
    // "Tira uma broca" tira uma; "tira a broca" tira o item.
    return { sku: item.sku, quantity: n ? Math.max(0, now - n) : 0 };
  }
  if (!n) return null;
  const quantity = kind === "more" ? now + n : n;
  return quantity >= 1 && quantity <= 100 ? { sku: item.sku, quantity } : null;
}

/* ---------- "Me avisa quando chegar" ---------- */
/** "Guarda pra mim", "salva o carrinho". */
export const wantsSaved = (text: string): boolean => /^(?:(?:pode|voce|vc|consegue|por favor|me|entao|e|deixa)\s)*(?:guarda\w*|salva\w*|segura\w*|reserva\w*|deixa\w*)(?: (?:o|a|meu|esse|esses|tudo|isso|carrinho|guardado|salvo|separado|reservado|pra|para|mim|ai|ate|amanha|depois|mais|tarde|por|favor))+$/.test(String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim());
export const savedText = (summary: string): string => `Seu carrinho está guardado nesta conversa. 🛒\n\n${summary}\n\nO estoque só fica garantido depois do pagamento. Quando quiser, escreva *montar pedido*.`;
export function wantsNotice(text: string): boolean {
  const t = bare(text);
  return t.split(" ").length <= 14 && !/\b(?:nao|pedido|entrega|sair|enviar|rastre\w*|pagamento)\b/.test(t) && /\b(?:me avis\w+|pode avisar|pode me avisar|quero (?:ser avisad[oa]|o aviso|que (?:me )?avis\w+)|avisa (?:quando|assim)|avise quando)\b/.test(t);
}

/* ---------- Horário ---------- */
export function asksHours(text: string): boolean {
  const t = bare(text);
  if (t.split(" ").length > 14 || /\b(?:entrega\w*|chega|pedido|retirad?\w*|ligar|liga|marcar|agendar|reuniao|tem|produto)\b/.test(t)) return false;
  return /\bhorarios? (?:de |do |da |e |eh )?(?:atendimento|funcionamento|voces|loja)\b|\b(?:qual|quais|que) (?:e |eh )?(?:o |os |seu |a )?(?:horarios?|horas?)(?: (?:voces|vcs|a loja|de voces|da loja)?.{0,12}(?:abre|abrem|fecha|fecham|atende|atendem|funciona\w*))?$|\bque horas (?:voces |vcs |a loja )?(?:abre|fecha|atende)m?\b|\bate que horas\b|\b(?:esta|estao|ta|tao) abert[oa]s?\b|\b(?:voces |vcs |loja )?(?:abre|abrem|atende|atendem|funciona|funcionam) (?:hoje|amanha|(?:no |aos |de |na )?(?:sabados?|domingos?|feriados?|segunda|sexta))\b/.test(t);
}
const SHORT = ["", "segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const clock = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`;
export function hoursText(h: Hours, returns: string | null, holiday = false): string {
  const groups: { from: number; to: number; at: string }[] = [];
  for (let d = 1; d <= 7; d++) {
    const w = h[d];
    if (!w?.open) continue;
    const at = `das ${clock(w.opens)} às ${clock(w.closes)}`, last = groups[groups.length - 1];
    if (last && last.to === d - 1 && last.at === at) last.to = d; else groups.push({ from: d, to: d, at });
  }
  if (!groups.length) return "";
  const lines = groups.map((g) => `• ${g.from === g.to ? SHORT[g.from] : `${SHORT[g.from]} ${g.to === g.from + 1 ? "e" : "a"} ${SHORT[g.to]}`}: ${g.at}`);
  return `Nossa equipe atende:\n${lines.join("\n")}\n\n${holiday ? "Em feriados o horário pode mudar. " : ""}${returns ? `Agora estamos fora do horário e a equipe volta ${returns}. ` : "Agora a equipe está atendendo. "}Eu fico por aqui a qualquer hora. 😊\n\nO que você procura?`;
}

/* ---------- IA fora do ar ---------- */
type Shown = { sku: string; name: string; price: number | null; inStock: boolean | null };
/** Produtos já conferidos no Magento viram resposta, em vez de deixar o cliente sem o preço. null = não há o que mostrar. */
export function plainAnswer(products: Shown[]): string | null {
  const ok = products.filter((p) => Number(p.price) > 0 && p.inStock === true).slice(0, 3);
  if (!ok.length) return null;
  const line = (p: Shown) => `*${p.name}* (SKU ${p.sku})\n${brl(Number(p.price))} a prazo, ${conditions(Number(p.price))}`;
  return ok.length === 1 ? `Encontrei este produto em estoque:\n\n${line(ok[0])}\n\nÉ esse que você procura?` : `Encontrei estas opções em estoque:\n\n${ok.map((p) => `• ${line(p)}`).join("\n\n")}\n\nAlguma delas é a que você procura?`;
}
