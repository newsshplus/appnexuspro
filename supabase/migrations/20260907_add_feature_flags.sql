-- Migration to add feature flag settings for AI Insights, WhatsApp integration and Audit tools
INSERT INTO system_settings (key, value, updated_at)
VALUES 
  ('enable_ai_insights', 'false', now()),
  ('enable_whatsapp_integration', 'false', now()),
  ('enable_audit_tools', 'false', now())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();