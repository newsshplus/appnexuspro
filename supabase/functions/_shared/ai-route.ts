import { applyEnvSecrets } from "./secrets.ts";
/**
 * Resolucao de rota de IA por caso de uso.
 *
 * As chaves `route_<task>_{provider,model,maxtokens}` em `system_settings` sao
 * configuradas no painel Admin (aba IA) e usadas aqui para que cada caso de uso
 * use o modelo definido pelo administrador.
 *
 * Sem esta resolucao as funcoes caem no `ai_model` global, ignorando a grade.
 */

/** Casos de uso da grade do Admin (ver AiProvidersManager). */
export type RouteTask = "images" | "copy" | "docs" | "complex";

export type AiRouteConfig = {
  /** model_id puro, sem prefixo de provider. */
  model: string;
  apiUrl: string;
  apiKey: string;
  maxTokens: number;
  provider: string;
  /** true quando a rota veio da grade do Admin (false = fallback). */
  fromRoutingTable: boolean;
};

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const XAI_URL = "https://api.x.ai/v1/chat/completions";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const LOVABLE_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

/** Teto por provider/modelo, para nao estourar a API. */
const MODEL_MAX_TOKENS: Record<string, number> = {
  "openai/gpt-oss-120b": 65536,
  "openai/gpt-oss-20b": 32768,
  "qwen/qwen3.8-27b": 32768,
  "qwen/qwen3.6-27b": 32768,
  "llama-3.1-8b-instant": 8192,
  "gemma2-9b-it": 8192,
};

const DEFAULT_MAX_TOKENS = 4096;

/** Modelos Groq descontinuados -> substituto atual. */
const GROQ_MODEL_ALIASES: Record<string, string> = {
  "meta-llama/llama-4-scout-17b-16e-instruct": "qwen/qwen3.8-27b",
  "meta-llama/llama-4-maverick-17b-128e-instruct": "qwen/qwen3.8-27b",
  "llama-3.2-90b-vision": "qwen/qwen3.8-27b",
  "llama-3.2-90b-vision-preview": "qwen/qwen3.8-27b",
  "llama-3.2-11b-vision": "qwen/qwen3.8-27b",
  "llama-3.2-11b-vision-preview": "qwen/qwen3.8-27b",
  "llama-3.3-70b-specdec": "qwen/qwen3.8-27b",
  "llama-3.3-70b-versatile": "openai/gpt-oss-120b",
  "mixtral-8x7b-32768": "openai/gpt-oss-120b",
  "qwen/qwen3-32b": "qwen/qwen3.8-27b",
};

/** Nomes corrompidos por traducao/autocomplete. */
const CORRUPTED_PATTERN = /plataforma|cchaveftokens|undefined|null/i;

/**
 * Prefixos que o NOSSO roteamento usa para escolher o provider.
 *
 * Modelos hospedados na Groq tem o nome da familia no proprio `model_id`
 * (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`), e nao o provider que os serve.
 * Por isso `openai/` e `google/` nunca sao removidos, a nao que o provider
 * escolhido na grade seja exatamente esse.
 */
const ROUTING_PREFIXES = ["groq", "grok", "xai", "9router", "nine", "nine-router", "openrouter", "lovable"];

/** Prefixos que identificam um provider quando NAO ha prefixo de roteamento. */
const PROVIDER_HINTS = ["openai", "google", "gemini", "anthropic", "claude"];

/** Provider quando o modelo nao tem prefixo de roteamento. */
function providerOf(model: string): string {
  const slash = model.indexOf("/");
  if (slash === -1) return "groq";
  const head = model.slice(0, slash).toLowerCase();
  if (ROUTING_PREFIXES.includes(head)) return head === "nine" || head === "nine-router" ? "9router" : head;
  // `openai/...` e `google/...` na rota Groq sao familias de modelo, nao provider.
  if (PROVIDER_HINTS.includes(head)) return "gateway";
  return "groq";
}

/**
 * Remove o prefixo de roteamento, preservando o `model_id` real.
 *
 * `groq/openai/gpt-oss-120b` -> `openai/gpt-oss-120b`
 * `openai/gpt-oss-120b`       -> `openai/gpt-oss-120b` (familia de modelo na Groq)
 * `google/gemini-2.5-flash`   -> `gemini-2.5-flash` (prefixo casa com o provider da rota)
 */
function stripPrefix(model: string, provider: string): string {
  const slash = model.indexOf("/");
  if (slash === -1) return model;
  const head = model.slice(0, slash).toLowerCase();
  if (ROUTING_PREFIXES.includes(head)) return model.slice(slash + 1);
  if (PROVIDER_HINTS.includes(head) && provider === head) return model.slice(slash + 1);
  return model;
}

function clampMaxTokens(requested: unknown, model: string): number {
  const limit = MODEL_MAX_TOKENS[model] || DEFAULT_MAX_TOKENS * 4;
  const parsed = Number.parseInt(String(requested ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return Math.min(limit, DEFAULT_MAX_TOKENS);
  }
  return Math.max(256, Math.min(parsed, limit));
}

type Settings = Record<string, string>;

/** Chave real tem formato `gsk_...`; mascarada seria `gsk_***`. */
function isRealKey(value: unknown): value is string {
  const v = String(value ?? "").trim();
  return v.length > 12 && !v.includes("***");
}

/**
 * Resolve qual chave Groq usar.
 *
 * O painel Admin guarda ate 3 chaves (`groq_api_key_1..3`); a chave legada
 * `groq_api_key` continua valendo como fallback. A rota pode fixar o slot via
 * `route_<task>_key_slot` (1..3); caso contrario usa a primeira disponivel.
 */
function pickGroqKey(slot: unknown, legacyKey: unknown, slots: string[]): string | null {
  const legacy = isRealKey(legacyKey) ? legacyKey.trim() : "";
  const slotAt = (i: number) => (isRealKey(slots[i]) ? slots[i].trim() : "");

  const wanted = Number.parseInt(String(slot ?? ""), 10);
  if (Number.isFinite(wanted)) {
    const picked = slotAt(Math.min(Math.max(wanted - 1, 0), slots.length - 1));
    if (picked) return picked;
  }
  if (legacy) return legacy;
  for (let i = 0; i < slots.length; i++) {
    const key = slotAt(i);
    if (key) return key;
  }
  return null;
}

/**
 * Resolve provider + endpoint + chave + max_tokens para um caso de uso.
 *
 * @param sb        cliente supabase (service role)
 * @param task      caso de uso da grade
 * @param fallback  modelo usado quando a grade nao tem valor valido
 */
export async function resolveAiRoute(
  sb: any,
  task: RouteTask,
  fallback: string
): Promise<AiRouteConfig> {
  const lovableKey = Deno.env.get("LOVABLE_API_KEY") || "";
  const keys = [
    `route_${task}_provider`,
    `route_${task}_model`,
    `route_${task}_maxtokens`,
    `route_${task}_key_slot`,
    "ai_model",
    "groq_api_key",
    "groq_api_key_1",
    "groq_api_key_2",
    "groq_api_key_3",
    "grok_api_key",
    "openrouter_key",
    "ninerouter_key",
    "ninerouter_url",
  ];

  const s: Settings = {};
  try {
    const { data } = await sb.from("system_settings").select("key, value").in("key", keys);
    (data || []).forEach((r: any) => {
      s[r.key] = r.value ?? "";
    });
    applyEnvSecrets(s as Record<string, any>);
  } catch (err) {
    console.error(`[ai-route] falha ao ler system_settings para "${task}":`, err);
  }

  const groqSlots = [s.groq_api_key_1, s.groq_api_key_2, s.groq_api_key_3];

  const routeModelRaw = (s[`route_${task}_model`] || "").trim();
  const routeProvider = (s[`route_${task}_provider`] || "").trim().toLowerCase();
  const hasValidRoute = Boolean(routeModelRaw && !CORRUPTED_PATTERN.test(routeModelRaw));

  // Grade do Admin tem prioridade; depois o ai_model global; depois o fallback do codigo.
  const rawModel = hasValidRoute
    ? routeModelRaw
    : (s.ai_model || "").trim() && !CORRUPTED_PATTERN.test(s.ai_model || "")
      ? s.ai_model
      : fallback;

  const provider = routeProvider || providerOf(rawModel);
  const modelId = stripPrefix(rawModel, provider);
  const aliasedModel = GROQ_MODEL_ALIASES[modelId] || modelId;

  if (aliasedModel !== modelId) {
    console.warn(`[ai-route] "${task}": modelo ${modelId} descontinuado, usando ${aliasedModel}`);
  }

  const maxTokens = clampMaxTokens(
    hasValidRoute ? s[`route_${task}_maxtokens`] : undefined,
    aliasedModel
  );

  const useNineRouter = provider === "9router" || provider === "nine" || provider === "nine-router";
  const useOpenRouter = provider === "openrouter";

  // Respeita o provider escolhido na grade quando ele tem credencial.
  if (useNineRouter && s.ninerouter_key) {
    const base = (s.ninerouter_url || "").replace(/\/+$/, "");
    if (base) {
      return { model: aliasedModel, apiUrl: `${base}/chat/completions`, apiKey: s.ninerouter_key, maxTokens, provider, fromRoutingTable: hasValidRoute };
    }
  }
  if (useOpenRouter && s.openrouter_key) {
    return { model: aliasedModel, apiUrl: OPENROUTER_URL, apiKey: s.openrouter_key, maxTokens, provider, fromRoutingTable: hasValidRoute };
  }
  if (provider === "grok" && s.grok_api_key) {
    return { model: aliasedModel, apiUrl: XAI_URL, apiKey: s.grok_api_key, maxTokens, provider, fromRoutingTable: hasValidRoute };
  }
  if (provider === "groq") {
    // Os tres slots de chave da Groq sao tentados em ordem (rate limit por chave).
    const slot = pickGroqKey(s[`route_${task}_key_slot`], s.groq_api_key, groqSlots);
    if (slot) {
      return { model: aliasedModel, apiUrl: GROQ_URL, apiKey: slot, maxTokens, provider, fromRoutingTable: hasValidRoute };
    }
    console.warn(`[ai-route] "${task}": provider groq sem chave, caindo para o gateway padrao`);
  }

  return { model: rawModel, apiUrl: LOVABLE_URL, apiKey: lovableKey, maxTokens, provider: "lovable", fromRoutingTable: false };
}
