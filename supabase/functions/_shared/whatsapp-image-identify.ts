import { buildCandidates, chatWithFailover, supportsVision } from "./ai-providers.ts";

export type ImageIdentification = { ok: boolean; description: string; queries: string[]; error?: string };

/** Baixa a imagem de um URL e devolve como data URL (limite de 4 MB). */
export async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (!buf.length || buf.length > 4_000_000) return null;
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const type = (r.headers.get("content-type") || "image/jpeg").split(";")[0];
    return `data:${type.startsWith("image/") ? type : "image/jpeg"};base64,${btoa(bin)}`;
  } catch (_) { return null; }
}

/**
 * Pede a um modelo com visão para identificar o produto da foto enviada pelo cliente.
 * Devolve uma descrição curta e termos de busca (do mais específico ao mais genérico) para o catálogo.
 */
export async function identifyProductImage(sb: any, dataUrl: string, caption = ""): Promise<ImageIdentification> {
  const all = await buildCandidates(sb, null);
  const cands = all.filter(supportsVision);
  if (!cands.length) return { ok: false, description: "", queries: [], error: "Nenhum modelo com visão está configurado." };
  const instruction = `Identifique o produto (ferramenta, máquina, peça ou equipamento) mostrado na imagem enviada por um cliente de loja de ferramentas.${caption ? ` Texto do cliente: "${caption}".` : ""}
Responda SOMENTE em JSON: {"produto":"nome genérico em português","marca":"se legível, senão vazio","modelo":"código/modelo se legível, senão vazio","caracteristicas":"o que se vê (cor, tipo, tamanho aparente, acessórios)","buscas":["até 4 termos de busca curtos em português, do mais específico ao mais genérico"],"duvidas":["o que ainda precisa perguntar ao cliente para achar o item certo (ex.: capacidade de carga, medidas, voltagem)"]}`;
  const result = await chatWithFailover(cands, {
    max_tokens: 700, temperature: 0.1,
    messages: (_c: unknown) => [{ role: "user", content: [{ type: "text", text: instruction }, { type: "image_url", image_url: { url: dataUrl } }] }],
  }, 30_000);
  if (!result.ok) return { ok: false, description: "", queries: [], error: result.errors.slice(-2).join(" | ").slice(0, 300) };
  const c = result.data?.choices?.[0]?.message?.content;
  const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((x: any) => x?.text || "").join("") : "";
  const m = text.match(/\{[\s\S]*\}/);
  let j: any = null;
  try { j = m ? JSON.parse(m[0]) : null; } catch (_) { j = null; }
  if (!j) return { ok: text.trim().length > 0, description: text.trim().slice(0, 400), queries: [] };
  const queries = (Array.isArray(j.buscas) ? j.buscas : []).map((q: unknown) => String(q).trim()).filter(Boolean).slice(0, 4);
  if (j.marca && j.modelo) queries.unshift(`${j.modelo}`.trim());
  const description = [
    j.produto && `Produto: ${j.produto}`, j.marca && `Marca: ${j.marca}`, j.modelo && `Modelo: ${j.modelo}`,
    j.caracteristicas && `Aspecto: ${j.caracteristicas}`,
    Array.isArray(j.duvidas) && j.duvidas.length && `Falta perguntar: ${j.duvidas.join("; ")}`,
  ].filter(Boolean).join(". ").slice(0, 700);
  return { ok: true, description, queries: [...new Set(queries as string[])].slice(0, 5) };
}
