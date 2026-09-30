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

-- 2) Modelo de score: precisa de VISÃO (anexos/PDFs), então usa Llama 4 Scout.
UPDATE public.system_settings
SET value = 'groq/meta-llama/llama-4-scout-17b-16e-instruct',
    updated_at = now()
WHERE key = 'score_ai_model'
  AND (
    value ILIKE '%plataforma%'
    OR value ILIKE '%cchaveftokens%'
    OR value ILIKE '%undefined%'
    OR value ILIKE '%null%'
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
  ('score_ai_model', 'groq/meta-llama/llama-4-scout-17b-16e-instruct', now()),
  ('ai_image_model', 'google/gemini-2.0-flash-exp', now())
ON CONFLICT (key) DO NOTHING;
