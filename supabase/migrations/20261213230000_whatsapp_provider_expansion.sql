-- Expanded WhatsApp providers, isolated per inbox. Existing provider values remain valid.
ALTER TABLE public.whatsapp_inboxes DROP CONSTRAINT IF EXISTS whatsapp_inboxes_provider_check;
ALTER TABLE public.whatsapp_inboxes
  ADD CONSTRAINT whatsapp_inboxes_provider_check
  CHECK (provider IN ('evolution_api','go_evolution_api','astracall_api','chcall_api','meta_cloud_api'));

ALTER TABLE public.whatsapp_inbox_secrets
  ADD COLUMN IF NOT EXISTS chcall_account_id TEXT,
  ADD COLUMN IF NOT EXISTS chcall_inbox_id TEXT,
  ADD COLUMN IF NOT EXISTS chcall_access_token TEXT,
  ADD COLUMN IF NOT EXISTS chcall_inbox_identifier TEXT,
  ADD COLUMN IF NOT EXISTS chcall_webhook_url TEXT,
  ADD COLUMN IF NOT EXISTS chcall_enabled BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.whatsapp_inboxes.provider IS
'Provider per inbox: evolution_api, go_evolution_api, astracall_api, chcall_api or meta_cloud_api. Credentials stay in whatsapp_inbox_secrets.';
COMMENT ON COLUMN public.whatsapp_inbox_secrets.chcall_access_token IS
'Chatwoot-compatible access token for the CHCall integration. Service-role access only.';

 
-- Private bucket for inbound WhatsApp media. Only Edge Functions using the
-- service-role key can read/write these objects; no public URLs are exposed.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'whatsapp-inbound',
  'whatsapp-inbound',
  false,
  20971520,
  ARRAY[
    'image/jpeg','image/png','image/webp','image/gif',
    'video/mp4','video/quicktime','video/webm',
    'audio/mpeg','audio/mp4','audio/ogg','audio/opus','audio/wav','audio/webm',
    'application/pdf','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
