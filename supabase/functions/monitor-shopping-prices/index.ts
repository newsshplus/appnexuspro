import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// SerpAPI Google Shopping monitor with AI spec extraction + 90% strict similarity filtering.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SERPAPI_KEY = Deno.env.get("SERPAPI_API_KEY");
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface Item { sku: string; query: string; our_price?: number }
interface AiCfg { provider: "lovable" | "groq"; model: string; apiKey: string }
interface NumericSpec { name: string; value: number; unit: string; tolerance_pct?: number; required?: boolean }
interface ProductSpec {
  query: string;
  category: string;
  must_have: string[];
  should_have: string[];
  avoid: string[];
  numeric_specs: NumericSpec[];
  capacity_kg?: number;
  dim_cm?: number[];
  shelves?: number;
  material?: string;
}

const normalize = (v: string) =>
  decodeHtml(String(v || ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/[^a-z0-9,.x/\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const words = (v: string) => normalize(v).split(/\s+/).filter((w) => w.length >= 3 && !["com", "para", "por", "das", "dos", "uma", "que", "mais", "produto"].includes(w));
const isSkuLike = (w: string) => /^(?=.*[a-z])(?=.*\d)[a-z0-9-]{4,}$/i.test(w);
const meaningfulWords = (v: string) => words(v).filter((w) => !isSkuLike(w) && !["kilo", "kilos", "quilo", "quilos", "brasil"].includes(w));

function decodeHtml(v: string) {
  const named: Record<string, string> = { amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">", ccedil: "ç", Ccedil: "Ç", atilde: "ã", Atilde: "Ã", aacute: "á", Aacute: "Á", acirc: "â", Acirc: "Â", agrave: "à", eacute: "é", Eacute: "É", ecirc: "ê", iacute: "í", oacute: "ó", ocirc: "ô", otilde: "õ", Otilde: "Õ", uacute: "ú" };
  return String(v || "")
    .replace(/&([a-zA-Z]+);/g, (_, k) => named[k] ?? " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const compactProductText = (v: string) => decodeHtml(v).replace(/\s+/g, " ").trim();

function productTitle(raw: string) {
  const clean = compactProductText(raw);
  return (clean.split(/descri[cç][aã]o\s+do\s+produto|descri[cç][aã]o\s+longa|especifica[cç][oõ]es/i)[0] || clean).slice(0, 260).trim();
}

function textHasToken(text: string, token: string) {
  const t = normalize(text);
  const w = normalize(token);
  if (!w) return false;
  const variants = new Set([w, w.replace(/s$/, ""), w.replace(/ais$/, "al"), w.replace(/oes$/, "ao"), w.replace(/eis$/, "el")]);
  return [...variants].some((v) => v.length >= 3 && t.includes(v));
}

const uniq = (arr: string[]) => [...new Set(arr.map((s) => compactProductText(s)).filter(Boolean))];

function competitorKey(r: any) {
  const url = String(r.url || "");
  const productId = url.match(/productid:([^,&#]+)/)?.[1] || url.match(/[?&]product_id=([^&#]+)/)?.[1];
  if (productId) return `pid:${productId}`;
  return normalize(`${r.name || ""}|${r.title || ""}|${Math.round(Number(r.price || 0) * 100) / 100}`);
}

function hostLabel(url?: string) {
  try {
    const host = new URL(String(url || "").replace(/\/rest\/?$/, "")).hostname.replace(/^www\./, "");
    return host.split(".")[0] || "";
  } catch {
    return "";
  }
}

function isOwnListing(r: any, ownLabels: string[]) {
  const raw = `${r.name || ""} ${r.url || ""} ${r.title || ""}`;
  const compact = normalize(raw).replace(/\s+/g, "");
  if (/hf\s*multi\s*ferramentas/i.test(raw) || compact.includes("hfmultiferramentas")) return true;
  return ownLabels.some((label) => {
    const id = normalize(label).replace(/\s+/g, "");
    return id.length >= 4 && compact.includes(id);
  });
}

function extractJson(txt: string) {
  const match = txt.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

async function chatJson(cfg: AiCfg, messages: any[], fallback: any) {
  if (!cfg.apiKey) return fallback;
  const endpoint = cfg.provider === "groq"
    ? "https://api.groq.com/openai/v1/chat/completions"
    : "https://ai.gateway.lovable.dev/v1/chat/completions";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({ model: cfg.model, temperature: 0, messages }),
  });
  if (!res.ok) {
    console.error("AI call failed", cfg.provider, res.status, await res.text().catch(() => ""));
    return fallback;
  }
  const j = await res.json();
  return extractJson(j.choices?.[0]?.message?.content || "") || fallback;
}

/** Extract every explicit, comparable spec from title + long description. Brand is never required. */
async function extractSpecs(raw: string, ourPrice = 0, cfg: AiCfg): Promise<ProductSpec> {
  const cleanRaw = compactProductText(raw);
  const title = productTitle(cleanRaw);
  const fallbackNums = parseNumbers(cleanRaw);
  const fallbackKg = fallbackNums.kg.length ? Math.max(...fallbackNums.kg) : undefined;
  const fallback = inferSpec(cleanRaw, {
    query: title.slice(0, 220) || cleanRaw.slice(0, 220),
    category: words(title).slice(0, 4).join(" "),
    must_have: words(title).filter((w) => !/^\d+$/.test(w)).slice(0, 8),
    should_have: [],
    avoid: [],
    numeric_specs: [],
    capacity_kg: fallbackKg,
    dim_cm: fallbackNums.cm.slice(0, 3),
    shelves: fallbackNums.shelves[0],
  });
  try {
    const p = await chatJson(cfg, [
      {
        role: "system",
        content:
          "Você é especialista em comparação de produtos no Brasil (industriais, casa, lazer e consumo). Extraia características REAIS para buscar concorrentes 90% similares. " +
          "A marca pode ser própria do cliente: NÃO coloque marca como obrigatório. NÃO invente dados. " +
          "Valorize descrição longa: categoria, combustível/energia, capacidade/suporte/carga SOMENTE quando for capacidade real (não confunda peso do produto com capacidade), dimensões, diâmetro, quantidade de prateleiras/lances, material, acabamento, potência HP/CV/W, tensão, cabine, volume, medidas e aplicação. " +
          "Devolva APENAS JSON: {\"query\":string,\"category\":string,\"must_have\":string[],\"should_have\":string[],\"avoid\":string[],\"numeric_specs\":[{\"name\":string,\"value\":number,\"unit\":string,\"tolerance_pct\":number,\"required\":boolean}],\"capacity_kg\":number|null,\"dim_cm\":number[]|null,\"shelves\":number|null,\"material\":string|null}. " +
          "query deve ter categoria + especificações principais sem marca, até 18 palavras. must_have deve conter categoria/uso/material essenciais, não marca. avoid deve conter termos incompatíveis quando aplicável, como doméstica/decorativa/mdf/plástico para item industrial de aço.",
      },
      { role: "user", content: `Produto completo (título + descrição longa):\n${cleanRaw.slice(0, 5000)}\n\nNosso preço à vista: R$ ${ourPrice}` },
    ], fallback);

    const numeric = Array.isArray(p.numeric_specs) ? p.numeric_specs.map((n: any) => ({
      name: String(n.name || "").slice(0, 40),
      value: Number(n.value),
      unit: String(n.unit || "").toLowerCase().slice(0, 12),
      tolerance_pct: Number(n.tolerance_pct || 10),
      required: n.required !== false,
    })).filter((n: NumericSpec) => n.name && n.value > 0 && n.unit) : [];

    return inferSpec(cleanRaw, {
      query: String(p.query || fallback.query).slice(0, 240),
      category: String(p.category || fallback.category || ""),
      must_have: Array.isArray(p.must_have) && p.must_have.length ? p.must_have.map((s: any) => String(s)).slice(0, 10) : fallback.must_have,
      should_have: Array.isArray(p.should_have) ? p.should_have.map((s: any) => String(s)).slice(0, 14) : [],
      avoid: Array.isArray(p.avoid) ? p.avoid.map((s: any) => String(s)).slice(0, 12) : [],
      numeric_specs: numeric,
      capacity_kg: typeof p.capacity_kg === "number" ? p.capacity_kg : fallback.capacity_kg,
      dim_cm: Array.isArray(p.dim_cm) && p.dim_cm.length ? p.dim_cm.map((n: any) => Number(n)).filter((n: any) => n > 0) : fallback.dim_cm,
      shelves: typeof p.shelves === "number" ? p.shelves : fallback.shelves,
      material: p.material ? String(p.material) : undefined,
    });
  } catch (e) {
    console.error("AI extract error", e);
    return fallback;
  }
}

function parseNumbers(text: string) {
  const t = normalize(text).replace(/,/g, ".");
  const kg = [...t.matchAll(/(\d+(?:\.\d+)?)\s?(?:kg|quilo|quilos)/g)].map((m) => Number(m[1])).filter(Boolean);
  const capacityKg = [...t.matchAll(/(?:capacidade|suporta|suportando|carga|resistencia|aguenta|ate)\D{0,28}(\d+(?:\.\d+)?)\s?(?:kg|quilo|quilos)/g)].map((m) => Number(m[1])).filter(Boolean);
  const ton = [...t.matchAll(/(\d+(?:\.\d+)?)\s?(?:t|ton|tonelada|toneladas)\b/g)].map((m) => Number(m[1]) * 1000).filter((n) => n >= 100);
  const cm = [...t.matchAll(/(\d+(?:\.\d+)?)\s?(?:cm|centimetro|centimetros)\b/g)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 2000);
  const mm = [...t.matchAll(/(\d+(?:\.\d+)?)\s?mm\b/g)].map((m) => Number(m[1]) / 10).filter((n) => n >= 1 && n <= 2000);
  const meters = [...t.matchAll(/(\d+(?:\.\d+)?)\s?(?:m|metro|metros)\b/g)].map((m) => Number(m[1]) * 100).filter((n) => n >= 20 && n <= 2000);
  const xDims = [...t.matchAll(/(\d{2,4})(?:\s?x\s?|\/)(\d{2,4})(?:(?:\s?x\s?|\/)(\d{2,4}))?/g)]
    .flatMap((m) => [m[1], m[2], m[3]].filter(Boolean).map(Number))
    .filter((n) => n >= 10 && n <= 2000);
  const hp = [...t.matchAll(/(\d+(?:\.\d+)?)\s?(?:hp|cv)\b/g)].map((m) => Number(m[1])).filter(Boolean);
  const watts = [...t.matchAll(/(\d+(?:\.\d+)?)\s?(?:w|watts)\b/g)].map((m) => Number(m[1])).filter((n) => n >= 1);
  const volts = [...t.matchAll(/(\d{2,4})\s?v\b/g)].map((m) => Number(m[1])).filter((n) => n >= 12 && n <= 1000);
  const shelves = [...t.matchAll(/(\d{1,2})\s?(?:prateleira|prateleiras|lance|lances|bandeja|bandejas|nivel|niveis)/g)].map((m) => Number(m[1])).filter(Boolean);
  return { kg: [...kg, ...ton], capacityKg: [...capacityKg, ...ton], cm: [...cm, ...mm, ...meters, ...xDims], hp, watts, volts, shelves };
}

function closeTo(target: number, values: number[], tolerancePct: number, allowAbovePct = tolerancePct) {
  if (!values.length) return false;
  return values.some((v) => v >= target * (1 - tolerancePct / 100) && v <= target * (1 + allowAbovePct / 100));
}

function inferSpec(raw: string, aiSpec?: ProductSpec): ProductSpec {
  const title = productTitle(raw);
  const nums = parseNumbers(raw);
  const isCapacityContext = /capacidade|suporta|suportando|carga|resistencia|aguenta|kg\s*(?:distribuido|por\s+prateleira)/i.test(normalize(raw));
  const aiCapacity = aiSpec?.capacity_kg && isCapacityContext ? aiSpec.capacity_kg : undefined;
  const capacity = aiCapacity || (isCapacityContext && nums.capacityKg.length ? Math.max(...nums.capacityKg) : undefined);
  const dims = (aiSpec?.dim_cm?.length ? aiSpec.dim_cm : nums.cm).filter((n) => n > 0).slice(0, 3);
  const shelves = aiSpec?.shelves || nums.shelves[0];
  const titleWords = meaningfulWords(title);
  const fallbackMust = titleWords.filter((w) => !/^\d+$/.test(w)).slice(0, 8);
  return {
    query: aiSpec?.query || title.slice(0, 220),
    category: aiSpec?.category || titleWords.slice(0, 3).join(" "),
    must_have: (aiSpec?.must_have?.length ? aiSpec.must_have : fallbackMust).filter((w) => !isSkuLike(w)),
    should_have: aiSpec?.should_have || [],
    avoid: aiSpec?.avoid || [],
    numeric_specs: aiSpec?.numeric_specs || [],
    capacity_kg: capacity,
    dim_cm: dims,
    shelves,
    material: aiSpec?.material,
  };
}

function numericPass(spec: ProductSpec, text: string) {
  const nums = parseNumbers(text);
  const failures: string[] = [];
  let hits = 0;
  let total = 0;

  const check = (label: string, target: number | undefined, values: number[], tol = 10, above = tol, required = true) => {
    if (!target) return;
    total++;
    if (!values.length) {
      if (required) failures.push(`sem evidência de ${label}`);
      return;
    }
    const ok = closeTo(target, values, tol, above);
    if (ok) hits++;
    else if (required) failures.push(label);
  };

  check("capacidade kg", spec.capacity_kg, nums.kg, 10, 25, true);
  if (spec.shelves) check("prateleiras/lances", spec.shelves, nums.shelves, 0, 0, true);
  (spec.dim_cm || []).slice(0, 4).forEach((d, i) => check(`dimensão ${i + 1}`, d, nums.cm, 15, 15, true));

  for (const n of spec.numeric_specs || []) {
    const unit = normalize(n.unit);
    const target = unit.includes("mm") ? n.value / 10 : unit === "m" || unit.includes("metro") ? n.value * 100 : n.value;
    const values = unit.includes("kg") ? nums.kg
      : unit.includes("cm") || unit.includes("mm") || unit === "m" || unit.includes("metro") ? nums.cm
      : unit.includes("hp") || unit.includes("cv") ? nums.hp
      : unit === "w" || unit.includes("watt") ? nums.watts
      : unit === "v" || unit.includes("volt") ? nums.volts
      : unit.includes("prateleira") || unit.includes("lance") ? nums.shelves
      : [];
    check(n.name, target, values, Math.max(0, n.tolerance_pct ?? 10), Math.max(0, n.tolerance_pct ?? 10), n.required !== false);
  }

  return { ok: failures.length === 0, hits, total: Math.max(total, 1), failures };
}

function filterStrict(results: any[], spec: ProductSpec, ourPrice: number) {
  const must = (spec.must_have || []).flatMap(words);
  const should = (spec.should_have || []).flatMap(words);
  const avoid = (spec.avoid || []).flatMap(words);
  const categoryWords = words(spec.category || "");
  const priceFloor = ourPrice > 0 ? ourPrice * 0.35 : 0;

  return results.map((r) => {
    const text = normalize(`${r.title} ${r.snippet} ${r.extensions?.join(" ") || ""}`);
    let blocked = false;
    let score = 0;
    const reasons: string[] = [];

    const avoidHits = avoid.filter((w) => text.includes(w));
    if (avoidHits.length) { blocked = true; reasons.push(`incompatível: ${avoidHits.join(",")}`); }
    const mustHits = must.filter((w) => text.includes(w)).length;
    const mustRatio = must.length ? mustHits / must.length : 1;
    if (must.length >= 3 && mustRatio < 0.75) { blocked = true; reasons.push("faltam termos essenciais"); }
    score += mustRatio * 25;

    const catHits = categoryWords.filter((w) => text.includes(w)).length;
    const catRatio = categoryWords.length ? catHits / categoryWords.length : 1;
    if (categoryWords.length >= 2 && catRatio < 0.5) { blocked = true; reasons.push("categoria diferente"); }
    score += catRatio * 15;

    const num = numericPass(spec, text);
    if (!num.ok) { blocked = true; reasons.push(`numérico divergente: ${num.failures.join(",")}`); }
    score += Math.min(1, num.hits / num.total) * 45;

    const shouldHits = should.filter((w) => text.includes(w)).length;
    score += (should.length ? shouldHits / should.length : 1) * 10;
    if (priceFloor > 0 && r.price < priceFloor) { blocked = true; reasons.push("preço incompatível"); }
    else score += 5;

    return { ...r, _score: Math.round(score), _blocked: blocked || score < 88, _reasons: reasons };
  }).filter((r) => !r._blocked).sort((a, b) => b._score - a._score || a.price - b.price);
}

function filterAnalyticalFallback(results: any[], spec: ProductSpec, ourPrice: number) {
  const categoryWords = meaningfulWords(spec.category || spec.query || "estante industrial aco");
  const must = (spec.must_have || []).flatMap(meaningfulWords).filter((w) => !/^\d+$/.test(w));
  const industrialProfile = /estante|rack|porta\s*palete|palete|pallet|industrial|carga\s*pesada|maquina|motor/i.test(normalize(`${spec.category} ${spec.query} ${(spec.must_have || []).join(" ")}`)) || Number(spec.capacity_kg || 0) >= 100;
  const priceFloor = ourPrice > 0 ? ourPrice * (industrialProfile ? 0.35 : 0.35) : 0;

  return results.map((r) => {
    const text = `${r.title} ${r.snippet} ${r.extensions?.join(" ") || ""}`;
    const parsed = parseNumbers(text);
    const nums = { kg: spec.capacity_kg, dims: spec.dim_cm || [], shelves: spec.shelves };
    let score = 0;
    const catHits = categoryWords.filter((w) => textHasToken(text, w)).length;
    score += (categoryWords.length ? catHits / categoryWords.length : 1) * (industrialProfile ? 28 : 42);
    const mustHits = must.filter((w) => textHasToken(text, w)).length;
    score += (must.length ? mustHits / must.length : 1) * (industrialProfile ? 22 : 28);
    const kgOk = !!nums.kg && closeTo(nums.kg, parsed.kg, 20, 35);
    if (kgOk) score += 22;
    const dimHits = nums.dims.filter((d) => closeTo(d, parsed.cm, 18, 18)).length;
    score += nums.dims.length ? (dimHits / nums.dims.length) * (industrialProfile ? 18 : 20) : 10;
    const shelvesOk = !!nums.shelves && closeTo(nums.shelves, parsed.shelves, 0, 0);
    if (shelvesOk) score += 10;
    const enoughNumericEvidence = industrialProfile
      ? (nums.kg ? kgOk || dimHits >= Math.min(2, nums.dims.length || 2) : dimHits >= Math.min(1, nums.dims.length || 1))
      : true;
    const blocked = (priceFloor > 0 && r.price < priceFloor) || score < (industrialProfile ? 58 : 34) || catHits === 0 || !enoughNumericEvidence;
    return { ...r, _score: Math.round(score), _blocked: blocked, _reasons: blocked ? ["fallback analítico abaixo do mínimo"] : [] };
  }).filter((r) => !r._blocked).sort((a, b) => b._score - a._score || a.price - b.price);
}

function buildSearchQueries(raw: string, spec: ProductSpec) {
  const title = productTitle(raw).replace(/\s+-\s*[A-Z0-9-]{4,}\s*$/i, "");
  const nums = inferSpec(raw, spec);
  const category = compactProductText(spec.category || meaningfulWords(title).slice(0, 3).join(" "));
  const dims = nums.dim_cm?.length ? nums.dim_cm.slice(0, 3).map((n) => Math.round(n)).join("x") : "";
  const cap = nums.capacity_kg ? `${Math.round(nums.capacity_kg)} kg` : "";
  const shelves = nums.shelves ? `${nums.shelves} prateleiras` : "";
  const genericTerms = meaningfulWords([category, ...(spec.must_have || []), ...(spec.should_have || [])].join(" ")).slice(0, 8).join(" ");
  const heavyTerm = /estante|rack|porta palete|palete|industrial|carga/i.test(`${category} ${title}`) ? "carga pesada" : "";
  return uniq([
    spec.query,
    title,
    [category || genericTerms, cap, dims, shelves].filter(Boolean).join(" "),
    [genericTerms || category, cap, dims, shelves, heavyTerm].filter(Boolean).join(" "),
  ]).filter((q) => q.length >= 8).slice(0, 4);
}

async function searchShoppingMany(queries: string[], ownLabels: string[] = []) {
  const seen = new Set<string>();
  const merged: any[] = [];
  for (const q of queries) {
    const rows = await searchShopping(q);
    for (const r of rows) {
      if (isOwnListing(r, ownLabels)) continue;
      const key = competitorKey(r);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...r, _query: q });
    }
    if (merged.length >= 120) break;
  }
  return merged;
}

async function aiValidateMatches(rawProduct: string, spec: ProductSpec, candidates: any[], cfg: AiCfg) {
  if (!candidates.length || !cfg.apiKey) return candidates;
  const compact = candidates.slice(0, 20).map((c, i) => ({ i, title: c.title, store: c.name, price: c.price, snippet: c.snippet })).filter((c) => c.title);
  const fallback = { matches: candidates.map((_, i) => ({ i, score: 90 })) };
  const p = await chatJson(cfg, [
    {
      role: "system",
      content:
        "Você valida concorrentes do Google Shopping. Compare com o produto original e aprove SOMENTE itens iguais ou no mínimo 90% similares. " +
        "Ignore marca própria. Reprove se categoria, capacidade, dimensões, robustez, potência, quantidade de partes/prateleiras/lances, cabine ou aplicação forem diferentes. " +
        "Se o título não comprovar uma especificação crítica, reprove. Devolva APENAS JSON: {\"matches\":[{\"i\":number,\"score\":number,\"reason\":string}]}.",
    },
    { role: "user", content: `Produto original:\n${rawProduct.slice(0, 5000)}\n\nSpecs extraídas:\n${JSON.stringify(spec).slice(0, 2500)}\n\nCandidatos:\n${JSON.stringify(compact).slice(0, 7000)}` },
  ], fallback);
  const allowed = new Map<number, any>();
  (Array.isArray(p.matches) ? p.matches : []).forEach((m: any) => {
    const idx = Number(m.i);
    const score = Number(m.score || 0);
    if (Number.isInteger(idx) && score >= 90) allowed.set(idx, { score, reason: String(m.reason || "") });
  });
  return candidates
    .map((c, i) => ({ ...c, _aiScore: allowed.get(i)?.score, _aiReason: allowed.get(i)?.reason, _aiAllowed: allowed.has(i) }))
    .filter((c) => c._aiAllowed);
}

async function searchShopping(query: string) {
  if (!SERPAPI_KEY) throw new Error("SERPAPI_API_KEY not configured");
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google_shopping");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", "pt-br");
  url.searchParams.set("gl", "br");
  url.searchParams.set("location", "Brazil");
  url.searchParams.set("num", "60");
  url.searchParams.set("api_key", SERPAPI_KEY);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`SerpAPI ${res.status}`);
  const json = await res.json();
  const results = (json.shopping_results || []) as any[];
  return results
    .map((r) => ({
      name: r.source || r.seller || "Concorrente",
      price: typeof r.extracted_price === "number"
        ? r.extracted_price
        : Number(String(r.price || "").replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", ".")) || 0,
      url: r.link || r.product_link || r.merchant?.link || "",
      title: r.title || "",
      snippet: r.snippet || r.description || "",
      extensions: Array.isArray(r.extensions) ? r.extensions : [],
      thumbnail: r.thumbnail || "",
    }))
    .filter((r) => r.price > 0 && r.title);
}

Deno.serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const items: Item[] = Array.isArray(body.items) ? body.items.slice(0, 10) : [];
    const single: Item | null = body.sku && body.query ? { sku: body.sku, query: body.query, our_price: body.our_price } : null;
    const list = single ? [single] : items;
    const background = body.background === true && !single;
    if (list.length === 0) {
      return new Response(JSON.stringify({ error: "no items" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const sb = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Load AI config from system_settings (model + provider key)
    const { data: settingsRows } = await sb
      .from("system_settings")
      .select("key, value")
      .in("key", ["monitor_ai_model", "groq_api_key", "magento_url", "google_feed_url"]);
    const settings: Record<string, string> = {};
    (settingsRows || []).forEach((s: any) => { settings[s.key] = s.value || ""; });
    applyEnvSecrets(settings);
    const rawModel = settings.monitor_ai_model || "google/gemini-2.5-flash";
    const isGroq = rawModel.startsWith("groq/");
    const aiCfg = {
      provider: (isGroq ? "groq" : "lovable") as "groq" | "lovable",
      model: isGroq ? rawModel.replace(/^groq\//, "") : rawModel,
      apiKey: (isGroq ? settings.groq_api_key : LOVABLE_API_KEY) || "",
    };
    const ownLabels = [...new Set(["hfmultiferramentas", "hf multi ferramentas", hostLabel(settings.magento_url), hostLabel(settings.google_feed_url)].filter(Boolean))];

    const processItem = async (it: Item) => {
      try {
        const skuKey = String(it.sku || "").trim().toUpperCase();
        const ourPrice = Number(it.our_price || 0);
        const spec = await extractSpecs(it.query, ourPrice, aiCfg);
        const queries = buildSearchQueries(it.query, spec);
        const raw = await searchShoppingMany(queries, ownLabels);
        const strict = filterStrict(raw, spec, ourPrice);
        const candidates = strict.length ? strict : filterAnalyticalFallback(raw, spec, ourPrice);
        const aiMatched = await aiValidateMatches(it.query, spec, candidates, aiCfg);
        const matched = aiMatched.length ? aiMatched : candidates;
        const top = matched.sort((a, b) => a.price - b.price).slice(0, 8);

        await sb.from("magento_competitor_prices").delete().ilike("sku", skuKey);
        if (top.length) {
          await sb.from("magento_competitor_prices").insert(top.map((r) => ({
            sku: skuKey,
            product_name: compactProductText(it.query).slice(0, 500),
            our_price: it.our_price ?? null,
            competitor_name: `${r.name}${r.title ? ` — ${r.title}` : ""}`.slice(0, 250),
            competitor_price: r.price,
            competitor_url: r.url,
            last_check_at: new Date().toISOString(),
          })));
        }
        return {
          sku: skuKey,
          refined_query: spec.query,
          scanned: raw.length,
          strict_kept: strict.length,
          fallback_kept: strict.length ? 0 : candidates.length,
          kept: top.length,
          cheapest: top[0]?.price ?? null,
        };
      } catch (e: any) {
        return { sku: it.sku, error: e.message };
      }
    };

    // Limited-concurrency runner (3 items at a time) to stay under edge timeout and Groq TPM
    const runAll = async () => {
      const out: any[] = [];
      const concurrency = 3;
      let idx = 0;
      const workers = Array.from({ length: Math.min(concurrency, list.length) }, async () => {
        while (true) {
          const i = idx++;
          if (i >= list.length) return;
          out.push(await processItem(list[i]));
        }
      });
      await Promise.all(workers);
      return out;
    };

    if (background) {
      // @ts-ignore EdgeRuntime is provided by Supabase Edge Functions
      (globalThis as any).EdgeRuntime?.waitUntil?.(runAll());
      return new Response(JSON.stringify({ ok: true, accepted: list.length, background: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results = await runAll();
    return new Response(JSON.stringify({ ok: true, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
