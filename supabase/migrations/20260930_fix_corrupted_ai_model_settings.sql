-- Corrige valores de modelo de IA corrompidos em system_settings.
--
-- Sintoma: AI API error [404]
--   "The model `a plataforma/a plataformaoss-120b` does not exist or you do not have access to it"
--
-- Causa raiz: substituicao textual (traducao/autocomplete) trocou o trecho
--   "openai/gpt-"  ->  "a plataforma"
--   "llama"        ->  "a plataforma"
-- Afetando: ai_model, score_ai_model, monitor_ai_model, ai_image_model.
--
-- O valor original de ai_model/monitor_ai_model era 'groq/openai/gpt-oss-120b'
-- (ver migration 20260817234811_57f35308-a235-411e-8bad-f88180a53352.sql).

-- 1) Modelos de texto (Groq): restaura o valor original conhecido.
UPDATE public.system_settings
SET value = 'groq/openai/gpt-oss-120b',
    updated_at = now()
WHERE key IN ('ai_model', 'monitor_ai_model')
  AND (
    value ILIKE '%plataforma%'
    OR value ILIKE '%cchaveftokens%'
    OR value ILIKE '%undefined%'
    OR value ILIKE '%null%'
    OR btrim(coalesce(value, '')) = ''
  );

-- 2) Modelo de score: precisa de VISÃO (anexos/PDFs).
--    Groq removeu os Llama 4 em 17/07/2026 (docs/deprecations);
--    o modelo multimodal atual é qwen/qwen3.8-27b.
UPDATE public.system_settings
SET value = 'groq/qwen/qwen3.8-27b',
    updated_at = now()
WHERE key = 'score_ai_model'
  AND (
    value ILIKE '%plataforma%'
    OR value ILIKE '%cchaveftokens%'
    OR value ILIKE '%undefined%'
    OR value ILIKE '%null%'
    OR value ILIKE '%llama-4-scout%'
    OR value ILIKE '%llama-4-maverick%'
    OR value ILIKE '%llama-3.2%vision%'
    OR value ILIKE '%qwen3-32b%'
    OR btrim(coalesce(value, '')) = ''
  );

-- 2b) Modelos de texto: descontinuados da Groq que ainda podem estar gravados.
UPDATE public.system_settings
SET value = 'groq/openai/gpt-oss-120b',
    updated_at = now()
WHERE key IN ('ai_model', 'monitor_ai_model')
  AND (
    value ILIKE '%plataforma%'
    OR value ILIKE '%cchaveftokens%'
    OR value ILIKE '%undefined%'
    OR value ILIKE '%null%'
    OR value ILIKE '%llama-4-scout%'
    OR value ILIKE '%llama-4-maverick%'
    OR value ILIKE '%llama-3.2%vision%'
    OR value ILIKE '%qwen3-32b%'
    OR value ILIKE '%llama-3.3-70b%'
    OR value ILIKE '%mixtral-8x7b%'
    OR btrim(coalesce(value, '')) = ''
  );

-- 3) Modelo de imagem (Google via gateway).
UPDATE public.system_settings
SET value = 'google/gemini-2.0-flash-exp',
    updated_at = now()
WHERE key = 'ai_image_model'
  AND (
    value ILIKE '%plataforma%'
    OR value ILIKE '%cchaveftokens%'
    OR value ILIKE '%undefined%'
    OR btrim(coalesce(value, '')) = ''
  );

-- 4) Desativa no registro de modelos os IDs corrompidos, para nunca entrarem
--    na lista de fallback da Edge Function.
DO $$
BEGIN
  IF to_regclass('public.ai_model_registry') IS NOT NULL THEN
    UPDATE public.ai_model_registry
    SET is_active = false
    WHERE model_id ILIKE '%plataforma%'
       OR model_id ILIKE '%cchaveftokens%'
       OR btrim(coalesce(model_id, '')) = '';
  END IF;
END $$;

-- 5) Garante que as chaves existam com valores válidos (não sobrescreve valores válidos).
INSERT INTO public.system_settings (key, value, updated_at)
VALUES
  ('ai_model', 'groq/openai/gpt-oss-120b', now()),
  ('monitor_ai_model', 'groq/openai/gpt-oss-120b', now()),
  ('score_ai_model', 'groq/qwen/qwen3.8-27b', now()),
  ('ai_image_model', 'google/gemini-2.0-flash-exp', now())
ON CONFLICT (key) DO NOTHING;

-- 6) Semeia a grade de roteamento por caso de uso com os valores confirmados
--    no painel Admin -> IA. Só preenche chaves ausentes; o Admin sobrescreve.
INSERT INTO public.system_settings (key, value, updated_at)
VALUES
  ('route_images_provider',  'groq', now()),
  ('route_images_model',     'qwen/qwen3.8-27b', now()),
  ('route_images_maxtokens', '8192', now()),

  ('route_copy_provider',    'groq', now()),
  ('route_copy_model',       'llama-3.1-8b-instant', now()),
  ('route_copy_maxtokens',   '2048', now()),

  ('route_docs_provider',    'groq', now()),
  ('route_docs_model',       'openai/gpt-oss-120b', now()),
  ('route_docs_maxtokens',   '16384', now()),

  ('route_complex_provider', 'groq', now()),
  ('route_complex_model',    'openai/gpt-oss-120b', now()),
  ('route_complex_maxtokens','16384', now())
ON CONFLICT (key) DO NOTHING;

-- Nota: `system_settings.key` ja e PRIMARY KEY (migration 20260313...), e o
-- ON CONFLICT (key) DO NOTHING acima depende disso. A constraint foi criada em
-- 20260916_fix_system_settings_unique.sql caso o banco legado precisasse de reparo.
-- A Edge Function usa os slots groq_api_key_1..3 com fallback para 'groq_api_key'.
