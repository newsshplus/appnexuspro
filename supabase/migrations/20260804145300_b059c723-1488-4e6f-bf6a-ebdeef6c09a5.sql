UPDATE public.system_settings 
SET value = 'groq/llama-3.2-90b-vision' 
WHERE key = 'score_ai_model';

UPDATE public.system_settings 
SET value = 'groq/llama-3.3-70b-versatile' 
WHERE key = 'ai_model';

UPDATE public.system_settings 
SET value = 'groq/llama-3.3-70b-versatile' 
WHERE key = 'monitor_ai_model';