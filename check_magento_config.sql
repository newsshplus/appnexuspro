INSERT INTO system_settings (key, value, updated_at) VALUES
  ('ai_model', 'groq/compound-mini', NOW()),
  ('groq_api_key', '', NOW()),
  ('grok_api_key', '', NOW()),
  ('openai_api_key', '', NOW()),
  ('gemini_api_key', '', NOW()),
  ('sheets_url', '', NOW()),
  ('sheets_gid', '0', NOW())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();