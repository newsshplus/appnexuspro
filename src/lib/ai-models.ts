/**
 * Catalogo de modelos de IA.
 *
 * Fonte da verdade: `GET https://api.groq.com/openai/v1/models` retorna os
 * modelos realmente disponiveis na conta. As listas abaixo sao apenas fallback
 * e knowledge base (aliases de modelos descontinuados, suporte a visao).
 *
 * Referencia de descontinuacoes: https://console.groq.com/docs/deprecations
 */

/** Prefixo que identifica o provedor Groq no formato `groq/<model_id>`. */
export const GROQ_PREFIX = "groq/";

/**
 * Modelos Groq descontinuados -> substituto atual.
 * Mantido em sincronia com analyze-credit-score/index.ts
 */
export const GROQ_MODEL_ALIASES: Record<string, string> = {
  // Llama 4 Scout: descontinuado em 17/07/2026
  "meta-llama/llama-4-scout-17b-16e-instruct": "qwen/qwen3.8-27b",
  "meta-llama/llama-4-maverick-17b-128e-instruct": "qwen/qwen3.8-27b",
  // Llama 3.2 vision: descontinuado em 14/04/2025
  "llama-3.2-90b-vision": "qwen/qwen3.8-27b",
  "llama-3.2-90b-vision-preview": "qwen/qwen3.8-27b",
  "llama-3.2-11b-vision": "qwen/qwen3.8-27b",
  "llama-3.2-11b-vision-preview": "qwen/qwen3.8-27b",
  // Llama 3.3 / Mixtral: descontinuado em 14/04/2025
  "llama-3.3-70b-specdec": "qwen/qwen3.8-27b",
  "llama-3.3-70b-versatile": "openai/gpt-oss-120b",
  "mixtral-8x7b-32768": "openai/gpt-oss-120b",
  // Qwen 3 32B: descontinuado em 17/07/2026
  "qwen/qwen3-32b": "qwen/qwen3.8-27b",
};

/** Modelos Groq com suporte a VISAO (imagens e PDF). */
export const GROQ_VISION_MODELS = new Set([
  "qwen/qwen3.8-27b",
  "qwen/qwen3.6-27b",
]);

/** Fallback usado quando a API de modelos da Groq nao pode ser consultada. */
export const GROQ_FALLBACK_MODELS = [
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.1-8b-instant",
  "gemma2-9b-it",
];

/** Modelo de visao padrao para analise de score de credito. */
export const DEFAULT_SCORE_VISION_MODEL = "qwen/qwen3.8-27b";

/** Modelo de texto padrao. */
export const DEFAULT_TEXT_MODEL = "openai/gpt-oss-120b";

/** Nomes corrompidos por traducao/autocomplete (ex: "groq/a plataforma/a plataformaoss-120b"). */
const CORRUPTED_PATTERN = /plataforma|cchaveftokens|undefined|null/i;

/** Remove o prefixo do provedor e devolve o `model_id` puro. */
export function stripProvider(rawModel?: string | null): string {
  if (!rawModel || typeof rawModel !== "string") return "";
  const trimmed = rawModel.trim();
  if (!trimmed) return "";
  if (trimmed.toLowerCase().startsWith(GROQ_PREFIX)) {
    return trimmed.slice(GROQ_PREFIX.length);
  }
  // "provider/model" de outros gateways (google/, grok/, nine/...) nao e Groq.
  if (trimmed.includes("/")) return trimmed;
  return trimmed;
}

/** true se o valor veio corrompido do banco/sistema. */
export function isCorruptedModel(rawModel?: string | null): boolean {
  return !rawModel || typeof rawModel !== "string" || CORRUPTED_PATTERN.test(rawModel);
}

/**
 * Normaliza um `model_id` de Groq aplicando aliases de modelos descontinuados.
 * Ex: "meta-llama/llama-4-scout-17b-16e-instruct" -> "qwen/qwen3.8-27b"
 */
export function applyGroqAlias(modelId: string): string {
  return GROQ_MODEL_ALIASES[modelId] || modelId;
}

/** Resolve o valor configurado para um `model_id` utilizavel. */
export function resolveGroqModelId(rawModel?: string | null, available?: Set<string> | null): string | null {
  if (isCorruptedModel(rawModel)) return null;
  const stripped = stripProvider(rawModel!);
  if (!stripped || stripped.includes("/") && !stripped.startsWith("qwen/") && !stripped.startsWith("meta-llama/") && !stripped.startsWith("openai/") && !stripped.startsWith("llama-") && !stripped.startsWith("gemma")) {
    return null;
  }
  const resolved = applyGroqAlias(stripped);
  if (available && !available.has(resolved)) return null;
  return resolved;
}

/**
 * Detecta suporte a visao (imagens/PDF).
 *
 * Cuidado: modelos atuais como `qwen/qwen3.8-27b` NAO tem "vision" no nome,
 * entao buscar apenas por "vision" falha silenciosamente.
 */
export function modelSupportsVision(modelId?: string | null): boolean {
  if (!modelId) return false;
  const id = stripProvider(modelId);
  if (!id) return false;
  if (GROQ_VISION_MODELS.has(id)) return true;
  if (GROQ_MODEL_ALIASES[id] && GROQ_VISION_MODELS.has(GROQ_MODEL_ALIASES[id])) return true;
  // Modelos servidos pelo 9Router sao tratados como multimodais: o roteador
  // aceita imagem/PDF e encaminha para um modelo com visao.
  if (modelId.toLowerCase().startsWith("9router/")) return true;
  const lower = id.toLowerCase();
  return (
    lower.includes("vision") ||
    lower.includes("multimodal") ||
    lower.includes("gpt-4o") ||
    lower.includes("gemini") ||
    lower.includes("claude") ||
    lower.includes("qwen") ||
    lower.includes("llava") ||
    lower.includes("pixtral")
  );
}

/** Descricao curta para exibir no seletor do Admin. */
export function describeModel(modelId: string, available?: Set<string> | null): string {
  const vision = modelSupportsVision(modelId);
  const aliases = vision ? " (análise de imagens/PDF)" : " (somente texto)";
  const unknown = available && !available.has(applyGroqAlias(stripProvider(modelId))) ? " ⚠️ indisponível na conta" : "";
  return `${modelId}${aliases}${unknown}`;
}
