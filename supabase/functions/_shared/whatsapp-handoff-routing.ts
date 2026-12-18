// Encaminhamento para humanos: escolhe o SETOR pelo assunto da conversa e monta cards de produtos.
import { resolveAiRoute } from "./ai-route.ts";

export type Sector = { id: string; name: string; keywords: string[] };

export async function loadSectors(sb: any, inboxId: string): Promise<Sector[]> {
  try {
    const { data } = await sb.from("whatsapp_teams").select("id, name, routing_keywords, inbox_id, is_active")
      .eq("is_active", true).or(`inbox_id.eq.${inboxId},inbox_id.is.null`).order("sort_order");
    return (data || []).map((t: any) => ({ id: String(t.id), name: String(t.name), keywords: Array.isArray(t.routing_keywords) ? t.routing_keywords : [] }));
  } catch (_) { return []; }
}

const plain = (v: string) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Casa o nome devolvido pela IA com um setor existente (tolerante a acento/caixa). */
export function matchSector(sectors: Sector[], name: string): Sector | null {
  const n = plain(name);
  if (!n) return null;
  return sectors.find((s) => plain(s.name) === n) || sectors.find((s) => plain(s.name).includes(n) || n.includes(plain(s.name))) || null;
}

/** Pede à IA para escolher o setor pelo conteúdo da conversa (melhor esforço; "" se não houver certeza). */
export async function classifySector(sb: any, sectors: Sector[], transcript: string): Promise<string> {
  if (sectors.length < 2) return sectors[0]?.name || "";
  try {
    const route = await resolveAiRoute(sb, "copy", "openai/gpt-oss-120b");
    if (!route.apiKey) return "";
    const list = sectors.map((s) => `- ${s.name}${s.keywords.length ? " (assuntos: " + s.keywords.join(", ") + ")" : ""}`).join("\n");
    const res = await fetch(route.apiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${route.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: route.model, max_tokens: 30, temperature: 0,
        messages: [
          { role: "system", content: "Escolhe o setor humano mais adequado para continuar este atendimento de WhatsApp, pelo assunto da conversa inteira. Responde SOMENTE com o nome exato de um setor da lista, ou NENHUM." },
          { role: "user", content: `SETORES:\n${list}\n\nCONVERSA:\n${transcript.slice(-2500)}` },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return "";
    const data = await res.json();
    const out = String(data?.choices?.[0]?.message?.content || "").replace(/["'`.]/g, "").trim();
    return matchSector(sectors, out)?.name || "";
  } catch (_) { return ""; }
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export type CardProduct = { sku: string; name: string; price: number | null; inStock: boolean | null };

/** Cards só de produtos em estoque, com preço e foto/link do feed. */
export function buildProductCards(products: CardProduct[], feed: { product_id: string; link?: string | null; image_link?: string | null }[]) {
  const cards: { sku: string; imageUrl: string; title: string; body: string; link: string }[] = [];
  const links: { sku: string; name: string; link: string; price: number }[] = [];
  for (const p of products) {
    if (p.inStock !== true || !p.price || p.price <= 0) continue;
    const f = feed.find((x) => x.product_id === p.sku);
    const link = f?.link || "";
    if (link) links.push({ sku: p.sku, name: p.name, link, price: p.price });
    if (f?.image_link && link && cards.length < 5) {
      const prazo = Math.round(p.price * 100) / 100;
      cards.push({
        sku: p.sku, imageUrl: f.image_link, link,
        title: p.name.slice(0, 60),
        body: `${brl(prazo)} em até 10x de ${brl(Math.round(prazo / 10 * 100) / 100)}\nPix/boleto à vista: ${brl(Math.round(prazo * 0.9 * 100) / 100)}\nSKU ${p.sku}`,
      });
    }
  }
  return { cards, links: links.slice(0, 5) };
}

export const linksText = (links: { name: string; link: string; price: number }[]) =>
  links.map((l) => `• ${l.name} — ${brl(l.price)}\n${l.link}`).join("\n\n");
