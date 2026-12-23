// Segredos: variável de ambiente do serviço de funções tem prioridade sobre o valor guardado em system_settings.
// Convenção: a chave de system_settings em MAIÚSCULAS é o nome da variável (groq_api_key -> GROQ_API_KEY).
//
// Para migrar um segredo: defina a variável no serviço de funções, confirme que tudo funciona e só então
// apague o valor da tabela (veja docs-planos/SEGURANCA_FASE1.md).

export const SECRET_SETTING_KEYS = [
  "groq_api_key", "groq_api_key_1", "groq_api_key_2", "groq_api_key_3",
  "grok_api_key", "openai_api_key", "gemini_api_key", "openrouter_key", "ninerouter_key",
  "stability_api_key", "unsplash_api_key", "scraper_api_key", "cnpja_api_key",
  "magento_access_token", "magento_access_token_secret", "magento_consumer_key", "magento_consumer_secret",
  "magento_username", "magento_password",
  "evolution_api_key", "admin_token", "integration_token",
];

/** Sobrescreve, no mapa de configurações, os valores que existirem como variável de ambiente. */
export function applyEnvSecrets<T extends Record<string, any>>(settings: T): T {
  for (const key of SECRET_SETTING_KEYS) {
    const fromEnv = (globalThis as typeof globalThis & { Deno?: { env: { get(name: string): string | undefined } } }).Deno?.env.get(key.toUpperCase());
    if (fromEnv) (settings as Record<string, any>)[key] = fromEnv;
  }
  return settings;
}

/** Lê um segredo isolado: ambiente primeiro, system_settings depois. */
export async function getSecret(sb: any, key: string): Promise<string | undefined> {
  const fromEnv = (globalThis as typeof globalThis & { Deno?: { env: { get(name: string): string | undefined } } }).Deno?.env.get(key.toUpperCase());
  if (fromEnv) return fromEnv;
  const { data } = await sb.from("system_settings").select("value").eq("key", key).maybeSingle();
  return data?.value || undefined;
}
