import { applyEnvSecrets } from "./secrets.ts";
// Provedores de IA cadastrados em Admin > Integrações (9Router, Groq, xAI/Grok, OpenAI, Gemini, OpenRouter, gateway).
// - listAvailableModels: modelos realmente disponíveis (consulta as APIs dos provedores) + os cadastrados à mão.
// - buildCandidates: ordem de tentativa (modelo escolhido primeiro, depois os padrões dos demais provedores).
// - chatWithFailover: chama o primeiro que responder; erro 404/429/5xx ou timeout passa para o próximo.
// Tudo roda no servidor: o navegador nunca chama os provedores (CORS bloqueava a 9Router).

export type ModelEntry = { id: string; provider: string; model: string; label: string; live: boolean };
export type Candidate = { id: string; provider: string; name: string; url: string; key: string; model: string };

const GROQ_CHAT = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS = "https://api.groq.com/openai/v1/models";
const XAI_CHAT = "https://api.x.ai/v1/chat/completions";
const XAI_MODELS = "https://api.x.ai/v1/models";
const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
const OPENAI_MODELS = "https://api.openai.com/v1/models";
const GEMINI_CHAT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const GEMINI_MODELS = "https://generativelanguage.googleapis.com/v1beta/openai/models";
const OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions";
const LOVABLE_CHAT = "https://ai.gateway.lovable.dev/v1/chat/completions";

/** Modelos Groq descontinuados -> substituto atual (era a causa do erro 404). */
const GROQ_ALIASES: Record<string, string> = {
  "llama-3.3-70b-versatile": "openai/gpt-oss-120b",
  "llama-3.3-70b-specdec": "openai/gpt-oss-120b",
  "mixtral-8x7b-32768": "openai/gpt-oss-120b",
  "meta-llama/llama-4-scout-17b-16e-instruct": "qwen/qwen3.8-27b",
  "meta-llama/llama-4-maverick-17b-128e-instruct": "qwen/qwen3.8-27b",
  "llama-3.2-90b-vision-preview": "qwen/qwen3.8-27b",
  "llama-3.2-11b-vision-preview": "qwen/qwen3.8-27b",
  "qwen/qwen3-32b": "qwen/qwen3.8-27b",
};
const DEFAULT_MODELS: Record<string, string> = {
  groq: "openai/gpt-oss-120b", grok: "grok-2", openai: "gpt-4o", gemini: "gemini-2.5-flash",
};
const CORRUPTED = /plataforma|cchaveftokens|undefined|null/i;
const NOT_CHAT = /whisper|audio|guard|tts|orpheus|playai|embed|moderation|transcribe|realtime|image|dall|search|vision-preview/i;

const clean = (v: unknown) => String(v ?? "").trim();
const isKey = (v: unknown) => { const t = clean(v); return t.length > 8 && !t.includes("***"); };

async function settings(sb: any): Promise<Record<string, string>> {
  const { data } = await sb.from("system_settings").select("key, value");
  const s: Record<string, string> = {};
  (data || []).forEach((r: any) => { s[r.key] = clean(r.value); });
  applyEnvSecrets(s as Record<string, any>);
  return s;
}

type Provider = { id: string; name: string; chat: string; models?: string; keys: string[] };
function providers(s: Record<string, string>): Provider[] {
  const out: Provider[] = [];
  if (isKey(s.ninerouter_key) && clean(s.ninerouter_url)) {
    let base = clean(s.ninerouter_url).replace(/\/+$/, "");
    if (!/\/v1$/.test(base)) base += "/v1";
    out.push({ id: "9router", name: "9Router", chat: `${base}/chat/completions`, models: `${base}/models`, keys: [s.ninerouter_key] });
  }
  const groqKeys = [...new Set([s.groq_api_key_1, s.groq_api_key_2, s.groq_api_key_3, s.groq_api_key].filter(isKey).map(clean))];
  // Rodízio aleatório: distribui o uso (e o rate limit) entre as chaves Groq e tenta outra se uma falhar.
  for (let i = groqKeys.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [groqKeys[i], groqKeys[j]] = [groqKeys[j], groqKeys[i]]; }
  if (groqKeys.length) out.push({ id: "groq", name: "Groq", chat: GROQ_CHAT, models: GROQ_MODELS, keys: groqKeys });
  if (isKey(s.grok_api_key)) out.push({ id: "grok", name: "xAI Grok", chat: XAI_CHAT, models: XAI_MODELS, keys: [s.grok_api_key] });
  if (isKey(s.openai_api_key)) out.push({ id: "openai", name: "OpenAI", chat: OPENAI_CHAT, models: OPENAI_MODELS, keys: [s.openai_api_key] });
  if (isKey(s.gemini_api_key)) out.push({ id: "gemini", name: "Gemini", chat: GEMINI_CHAT, models: GEMINI_MODELS, keys: [s.gemini_api_key] });
  if (isKey(s.openrouter_key)) out.push({ id: "openrouter", name: "OpenRouter", chat: OPENROUTER_CHAT, keys: [s.openrouter_key] });
  const lov = Deno.env.get("LOVABLE_API_KEY");
  if (lov) out.push({ id: "lovable", name: "Gateway", chat: LOVABLE_CHAT, keys: [lov] });
  return out;
}

async function fetchJson(url: string, key: string, ms = 8000): Promise<any | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: c.signal });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}

/** Separa "provedor/modelo" no id escolhido na tela. Aceita o formato antigo ("google/gemini-2.5-flash"). */
export function splitEngine(engine: string | undefined | null, available: Provider[]): { provider: string; model: string } | null {
  const e = clean(engine);
  if (!e || CORRUPTED.test(e)) return null;
  const head = e.split("/")[0].toLowerCase();
  const tail = e.slice(head.length + 1);
  const ids = new Set(available.map((p) => p.id));
  if (ids.has(head) && tail) return { provider: head, model: tail };
  if (head === "nine" || head === "nine-router") return ids.has("9router") && tail ? { provider: "9router", model: tail } : null;
  if (head === "xai") return ids.has("grok") && tail ? { provider: "grok", model: tail } : null;
  // formatos antigos: google/gemini-*, openai/gpt-* (nome da família do modelo, não o provedor)
  if (head === "google" && ids.has("lovable")) return { provider: "lovable", model: e };
  if (head === "google" && ids.has("gemini")) return { provider: "gemini", model: tail };
  if (head === "openai" && ids.has("openai") && /^gpt|^o\d/.test(tail)) return { provider: "openai", model: tail };
  return null;
}

let CACHE: { at: number; list: ModelEntry[] } | null = null;

export async function listAvailableModels(sb: any, force = false): Promise<{ models: ModelEntry[]; default: string | null }> {
  const s = await settings(sb);
  if (!force && CACHE && Date.now() - CACHE.at < 5 * 60_000) return { models: CACHE.list, default: pickDefault(CACHE.list, s) };
  const provs = providers(s);
  const found = new Map<string, ModelEntry>();
  const add = (provider: string, model: string, live: boolean) => {
    if (!model || CORRUPTED.test(model)) return;
    const m = model.replace(new RegExp(`^${provider}/`, "i"), "");
    if (provider === "groq" && GROQ_ALIASES[m]) return; // descontinuado: não oferece
    const id = `${provider}/${m}`;
    if (!found.has(id)) found.set(id, { id, provider, model: m, label: m, live });
    else if (live) found.get(id)!.live = true;
  };

  await Promise.all(provs.map(async (p) => {
    if (!p.models) return;
    for (const key of p.keys) {
      const d = await fetchJson(p.models, key);
      const arr: any[] = d?.data || d?.models || [];
      if (!arr.length) continue;
      arr.forEach((m) => {
        const id = clean(m?.id || m?.name).replace(/^models\//, "");
        if (!id || NOT_CHAT.test(id)) return;
        if (p.id === "openai" && !/^(gpt|o\d|chatgpt)/.test(id)) return;
        if (p.id === "gemini" && !/gemini/.test(id)) return;
        add(p.id, id, true);
      });
      break;
    }
  }));

  // Cadastrados à mão no Admin (grade de rotas e lista da 9Router), mesmo que a consulta ao provedor falhe.
  clean(s.ninerouter_models).split(",").map(clean).filter(Boolean).forEach((m) => { if (provs.some((p) => p.id === "9router")) add("9router", m, false); });
  ["docs", "complex", "copy", "images"].forEach((t) => {
    const prov = clean(s[`route_${t}_provider`]).toLowerCase();
    const model = clean(s[`route_${t}_model`]);
    if (!model) return;
    const target = provs.find((p) => p.id === prov || (prov.includes("nine") && p.id === "9router"));
    if (target) add(target.id, model, false);
  });
  // Modelos ativos do registro sincronizado (Groq).
  try {
    const { data } = await sb.from("ai_model_registry").select("provider, model_id, is_active").eq("is_active", true);
    (data || []).forEach((r: any) => { if (provs.some((p) => p.id === String(r.provider).toLowerCase())) add(String(r.provider).toLowerCase(), r.model_id, false); });
  } catch { /* tabela opcional */ }

  const order = ["9router", "groq", "grok", "openai", "gemini", "openrouter", "lovable"];
  const list = [...found.values()].sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider) || a.model.localeCompare(b.model));
  CACHE = { at: Date.now(), list };
  return { models: list, default: pickDefault(list, s) };
}

function pickDefault(list: ModelEntry[], s: Record<string, string>): string | null {
  const route = clean(s.route_docs_model);
  if (route) { const hit = list.find((m) => m.id.endsWith(`/${route.replace(/^[a-z0-9-]+\//i, "")}`) || m.model === route); if (hit) return hit.id; }
  return list[0]?.id ?? null;
}

/** Ordem de tentativa: o modelo escolhido (todas as chaves do provedor) e depois um modelo padrão de cada provedor restante. */
export async function buildCandidates(sb: any, engine?: string | null): Promise<Candidate[]> {
  const s = await settings(sb);
  const provs = providers(s);
  if (!provs.length) throw new Error("Nenhum provedor de IA cadastrado. Cadastre 9Router ou Groq em Admin > Integrações.");
  const out: Candidate[] = [];
  const push = (p: Provider, model: string) => {
    let m = model;
    if (p.id === "groq") m = GROQ_ALIASES[m] || m;
    p.keys.forEach((key, i) => {
      const id = `${p.id}/${m}`;
      if (!out.some((c) => c.id === id && c.key === key)) out.push({ id, provider: p.id, name: `${p.name}${p.keys.length > 1 ? ` (chave ${i + 1})` : ""} ${m}`, url: p.chat, key, model: m });
    });
  };
  const chosen = splitEngine(engine, provs);
  if (chosen) push(provs.find((p) => p.id === chosen.provider)!, chosen.model);
  const { models } = await listAvailableModels(sb);
  for (const p of provs) {
    const registered = models.filter((m) => m.provider === p.id);
    const preferred = registered.find((m) => m.model === DEFAULT_MODELS[p.id]) || registered[0];
    const fallbackModel = preferred?.model || DEFAULT_MODELS[p.id];
    if (fallbackModel) push(p, fallbackModel);
  }
  return out;
}

/** O modelo aceita imagem? (Groq só alguns; 9Router/OpenRouter depende do modelo). */
export function supportsVision(c: Candidate): boolean {
  const m = c.model.toLowerCase();
  switch (c.provider) {
    case "groq": return /qwen3\.[68]|llama-4|vision|\bvl\b|scout|maverick/.test(m);
    case "openai": return /gpt-4o|gpt-4\.1|gpt-5|^o3|^o4|vision/.test(m);
    case "grok": return /vision|grok-4/.test(m);
    case "gemini": case "lovable": return true;
    default: return /claude|gpt-4o|gpt-4\.1|gpt-5|gemini|vision|\bvl\b|llava|pixtral|gemma-3|llama-4|qwen.*vl/.test(m); // 9router, openrouter
  }
}

/**
 * Candidatos que enxergam imagem: buildCandidates traz só o modelo padrão de cada provedor (na Groq é um de texto),
 * então aqui entram também os modelos com visão que cada provedor tem disponíveis (até 2 por provedor).
 */
export async function buildVisionCandidates(sb: any): Promise<Candidate[]> {
  const base = await buildCandidates(sb, null);
  const { models } = await listAvailableModels(sb);
  const out = base.filter(supportsVision);
  for (const provider of [...new Set(base.map((c) => c.provider))]) {
    const own = base.filter((c) => c.provider === provider);
    const usable = models.filter((m) => m.provider === provider && supportsVision({ ...own[0], model: m.model }))
      .sort((a, b) => Number(b.live) - Number(a.live)).map((m) => m.model);
    if (provider === "groq" && !usable.length) usable.push(GROQ_ALIASES["llama-3.2-90b-vision-preview"]);
    for (const model of usable.slice(0, 2)) for (const key of [...new Set(own.map((c) => c.key))]) {
      const id = `${provider}/${model}`;
      if (!out.some((c) => c.id === id && c.key === key)) out.push({ ...own[0], id, key, model, name: `${own[0].name.replace(own[0].model, "").trim()} ${model}` });
    }
  }
  return out;
}

/** Resposta em JSON ou em SSE ("data: {...}"): alguns gateways (9Router) transmitem mesmo sem pedir. Junta os trechos. */
function parseChatBody(text: string): any {
  const t = text.trim();
  try { return JSON.parse(t); } catch { /* tenta SSE */ }
  let content = "";
  let last: any = null;
  for (const line of t.split("\n")) {
    const l = line.trim();
    if (!l.startsWith("data:")) continue;
    const payload = l.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const j = JSON.parse(payload);
      last = j;
      const ch = j.choices?.[0];
      content += ch?.delta?.content ?? ch?.message?.content ?? "";
    } catch { /* trecho incompleto */ }
  }
  if (!content && !last) throw new Error("resposta inválida do provedor");
  return { ...(last || {}), choices: [{ message: { role: "assistant", content } }] };
}

export type ChatResult = { ok: true; data: any; used: Candidate; errors: string[] } | { ok: false; status: number; errors: string[] };

type Msgs = unknown[] | ((c: Candidate) => unknown[] | null);

/**
 * Chama os candidatos em ordem até um responder. 402 (sem crédito) interrompe com esse status.
 * `messages` pode ser uma função por candidato (ex.: mandar imagem só para modelos com visão); devolver null pula o candidato.
 */
export async function chatWithFailover(cands: Candidate[], body: Record<string, unknown> & { messages: Msgs }, timeoutMs = 60_000, totalMs = Infinity): Promise<ChatResult> {
  const errors: string[] = [];
  const deadline = Date.now() + totalMs;
  for (const c of cands) {
    const messages = typeof body.messages === "function" ? (body.messages as (c: Candidate) => unknown[] | null)(c) : body.messages;
    if (!messages) { errors.push(`${c.name}: pulado (sem suporte a imagem)`); continue; }
    const left = deadline - Date.now();
    if (left < 1500) { errors.push("tempo total esgotado"); break; }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), Math.min(timeoutMs, left));
    try {
      const r = await fetch(c.url, {
        method: "POST", signal: ctrl.signal,
        headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, messages, model: c.model, stream: false }),
      });
      const txt = await r.text().catch(() => "");
      if (r.ok) {
        try { return { ok: true, data: parseChatBody(txt), used: c, errors }; }
        catch (e: any) { errors.push(`${c.name}: ${e?.message || "resposta inválida"}`); continue; }
      }
      errors.push(`${c.name}: HTTP ${r.status}${txt ? ` ${txt.slice(0, 160)}` : ""}`);
      if (r.status === 402) return { ok: false, status: 402, errors };
    } catch (e: any) {
      errors.push(`${c.name}: ${e?.name === "AbortError" ? "tempo esgotado" : (e?.message || "falha de rede")}`);
    } finally { clearTimeout(t); }
  }
  return { ok: false, status: 502, errors };
}
