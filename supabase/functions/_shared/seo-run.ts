// Gera a sugestão de SEO de um produto: pesquisa os termos, escreve com a IA configurada no Admin e confere contra os dados reais.
import { buildCandidates, chatWithFailover, listAvailableModels } from "./ai-providers.ts";
import { compare, finish, invented, lostNumbers, plain, readJson, seeds, sortTerms, type SeoText } from "./seo.ts";

const attr = (p: any, code: string) => { const v = p?.custom_attributes?.find((a: any) => a.attribute_code === code)?.value; return typeof v === "string" || typeof v === "number" ? String(v) : ""; };
export const textOf = (p: any): SeoText => ({ name: String(p?.name || ""), meta_title: attr(p, "meta_title"), meta_description: attr(p, "meta_description"), short_description: attr(p, "short_description"), description: attr(p, "description") });
export const sizeOf = (p: any) => { const [l, w, h] = ["length", "width", "height"].map((k) => attr(p, `ts_dimensions_${k}`)); return { l, w, h, weight: p?.weight ? String(p.weight) : "" }; };

async function getJson(url: string): Promise<any> {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { Accept: "application/json" } }); return r.ok ? JSON.parse(await r.text()) : null; } catch { return null; }
}
/** O que as pessoas digitam no Google e no Google Shopping para este tipo de produto. Vai só o começo do nome. */
export async function searchTerms(name: string): Promise<{ found: string[]; sources: string[] }> {
  const found: string[] = [], sources: string[] = [];
  const add = (from: string, l: unknown[]) => { const t = l.map((x) => String(x || "").trim()).filter((x) => x && x.length < 70); if (t.length && !sources.includes(from)) sources.push(from); for (const x of t) if (!found.some((f) => f.toLowerCase() === x.toLowerCase())) found.push(x); };
  const ask = (q: string, shop: string) => getJson(`https://suggestqueries.google.com/complete/search?client=firefox${shop}&hl=pt-BR&gl=br&ie=utf-8&oe=utf-8&q=${encodeURIComponent(q)}`);
  const jobs = seeds(name).flatMap((q) => [["Google", ask(q, "")], ["Google Shopping", ask(q, "&ds=sh")]] as [string, Promise<any>][]);
  // Na ordem das perguntas, não da chegada: o mesmo produto dá sempre os mesmos termos.
  for (const [from, job] of jobs) { const j = await job; if (Array.isArray(j?.[1])) add(from, j[1]); }
  return { found, sources };
}

export async function suggestSeo(sb: any, p: any, siteTerms: string[] = []) {
  const original = textOf(p), size = sizeOf(p), num = (s: string) => Number(s.replace(",", ".")) > 0;
  const facts = [`SKU: ${p.sku}`, num(size.l) && num(size.w) && num(size.h) ? `Medidas (cm): comprimento ${size.l}, largura ${size.w}, altura ${size.h}` : "", Number(size.weight) > 0 && Number(size.weight) !== 1 ? `Peso (kg): ${size.weight}` : ""].filter(Boolean);
  const source = [original.name, original.meta_title, original.meta_description, original.short_description, original.description, ...facts].join("\n");
  const web = await searchTerms(original.name), terms = sortTerms([...siteTerms, ...web.found], source);
  const prompt = `Reescreva os textos deste produto para uma loja brasileira de ferramentas, em português do Brasil.

DADOS REAIS (única fonte permitida):
Nome: ${original.name}
${facts.join("\n")}
Meta título atual: ${original.meta_title || "(vazio)"}
Meta descrição atual: ${original.meta_description || "(vazia)"}
Descrição curta atual: ${plain(original.short_description).slice(0, 1500) || "(vazia)"}
Descrição completa atual: ${plain(original.description).slice(0, 7000) || "(vazia)"}

TERMOS PESQUISADOS que descrevem este produto (use de forma natural, o primeiro é o principal): ${terms.use.join("; ") || seeds(original.name).join("; ")}
OUTROS TERMOS da pesquisa: ${terms.related.join("; ") || "nenhum"}. Só use se for outro nome do mesmo produto. Nunca cite outra marca, medida ou variação.

REGRAS:
- Não invente nada. Se um dado não está acima, não escreva: material, medida, garantia, certificação, estoque, preço, frete, itens inclusos.
- Mantenha marca, código, medidas e todas as informações técnicas que já existem.
- Pode explicar para que serve este tipo de ferramenta, sem prometer desempenho.
- Sem frases vazias, sem exagero, sem palavras todas em maiúsculas.
- name: 40 a 80 caracteres, começa pelo tipo do produto, mantém marca e código.
- meta_title: 35 a 60 caracteres.
- meta_description: 120 a 160 caracteres, com o termo principal e um convite como "Confira" ou "Veja".
- short_description: HTML <ul><li>, de 3 a 5 tópicos curtos com fatos do produto.
- description: HTML só com <h2>, <h3>, <p>, <ul>, <li>, <strong>. Uso, características e especificações, com subtítulos. Passe de 120 palavras apenas se houver o que dizer.

Responda só com JSON: {"name":"","meta_title":"","meta_description":"","short_description":"","description":"","diagnosis":"uma frase sobre o principal problema do texto atual"}`;
  const { default: engine } = await listAvailableModels(sb), cands = await buildCandidates(sb, engine), messages: any[] = [{ role: "system", content: "Você escreve textos de produto fiéis aos dados recebidos. Responde só com JSON válido." }, { role: "user", content: prompt }];
  const started = Date.now(); let best: SeoText | null = null, diagnosis = "", problem = "", list = cands;
  for (let turn = 0; turn < 2; turn++) {
    const left = 95_000 - (Date.now() - started); if (left < 12_000) break;
    const res = await chatWithFailover(list, { messages, temperature: 0.3, max_tokens: 4000 }, 45_000, left);
    if (res.ok === false) { problem = res.errors.slice(-2).join("; ") || "nenhum provedor respondeu"; break; }
    const raw = String(res.data?.choices?.[0]?.message?.content || ""), j = readJson(raw);
    // Resposta sem JSON: tenta de novo, começando pelo provedor seguinte.
    if (!j) { problem = "a IA respondeu fora do formato"; const i = list.indexOf(res.used); list = [...list.slice(i + 1), ...list.slice(0, i + 1)]; continue; }
    const text = finish(j as any, source); problem = "";
    if (!best) best = text; else for (const k of Object.keys(text) as (keyof SeoText)[]) if (text[k]) best[k] = text[k];
    diagnosis = typeof j.diagnosis === "string" ? plain(j.diagnosis).slice(0, 300) : diagnosis;
    const bad = [...new Set(["name", "meta_title", "meta_description", "short_description", "description"].flatMap((k) => invented(String((j as any)[k] || ""), source)))], lost = lostNumbers(original.description, `${best.description} ${best.short_description}`), empty = Object.entries(best).filter(([, v]) => !v).map(([k]) => k);
    if (!bad.length && !lost.length && !empty.length) break;
    messages.push({ role: "assistant", content: raw.slice(0, 12000) }, { role: "user", content: `Corrija e devolva o JSON completo.${bad.length ? ` Tire o que não está nos dados: ${bad.join(", ")}.` : ""}${lost.length ? ` Recoloque na descrição estes dados do texto atual: ${lost.join(", ")}.` : ""}${empty.length ? ` Refaça dentro das regras de tamanho: ${empty.join(", ")}.` : ""}` });
  }
  if (!best) throw new Error(`A IA não conseguiu escrever agora: ${problem || "tempo esgotado"}`);
  return { sku: p.sku, enabled: p.status === 1, original, generated: best, size, terms: terms.use, related: terms.related, sources: [...(siteTerms.length ? ["Busca do site"] : []), ...web.sources], lost: lostNumbers(original.description, `${best.description} ${best.short_description}`), diagnosis, scores: compare(original, best, terms.use) };
}

/** Termos que os clientes digitaram na busca da própria loja e que descrevem o produto. */
export async function storeTerms(sb: any, name: string): Promise<string[]> {
  const q = seeds(name).pop()?.split(" ")[0]; if (!q || q.length < 4) return [];
  try { const { data } = await sb.from("magento_search_terms").select("term,uses_count").ilike("term", `%${q}%`).order("uses_count", { ascending: false }).limit(30); return [...new Set<string>((data || []).map((r: any) => String(r.term || "").trim()).filter(Boolean))].slice(0, 15); } catch { return []; }
}
