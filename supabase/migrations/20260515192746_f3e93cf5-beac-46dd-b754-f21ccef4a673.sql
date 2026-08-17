UPDATE public.system_settings 
SET value = 'groq/llama-3.3-70b-versatile' 
WHERE key = 'content_ai_model';

UPDATE public.system_settings 
SET value = 'google/gemini-2.5-flash' 
WHERE key = 'ai_model';