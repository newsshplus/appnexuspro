DELETE FROM system_settings WHERE key IN ('magento_url', 'magento_username', 'magento_password', 'magento_access_token', 'ai_model', 'groq_api_key', 'grok_api_key', 'openai_api_key', 'gemini_api_key', 'sheets_url', 'sheets_gid');

INSERT INTO system_settings (key, value, updated_at) VALUES
  ('ai_model', 'groq/compound-mini', NOW()),
  ('groq_api_key', '', NOW()),
  ('grok_api_key', '', NOW()),
  ('openai_api_key', '', NOW()),
  ('gemini_api_key', '', NOW()),
  ('sheets_url', '', NOW()),
  ('sheets_gid', '0', NOW()),
  ('magento_url', '', NOW()),
  ('magento_username', '', NOW()),
  ('magento_password', '', NOW()),
  ('magento_access_token', '')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();