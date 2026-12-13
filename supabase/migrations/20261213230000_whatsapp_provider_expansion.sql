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
