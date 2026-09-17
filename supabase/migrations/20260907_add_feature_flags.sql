-- Migration to add feature flag settings for AI Insights, WhatsApp integration and Audit tools
INSERT INTO system_settings (key, value, updated_at)
VALUES
  ('enable_ai_insights', 'true', now()),
  ('enable_whatsapp_integration', 'true', now()),
  ('enable_audit_tools', 'true', now())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();