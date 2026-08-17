UPDATE public.system_settings 
SET value = 'groq/llama-3.2-90b-vision' 
WHERE key = 'score_ai_model' AND value = 'groq/llama-3.2-90b-vision-preview';

UPDATE public.system_settings 
SET value = 'groq/llama-3.2-11b-vision' 
WHERE key = 'score_ai_model' AND value = 'groq/llama-3.2-11b-vision-preview';

UPDATE public.system_settings 
SET value = 'groq/llama-3.2-90b-vision' 
WHERE key = 'ai_model' AND value = 'groq/llama-3.2-90b-vision-preview';

UPDATE public.system_settings 
SET value = 'groq/llama-3.2-11b-vision' 
WHERE key = 'ai_model' AND value = 'groq/llama-3.2-11b-vision-preview';