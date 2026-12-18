-- Base segura: tabela de segredos das caixas (sem apagar nada das colunas antigas).
CREATE TABLE IF NOT EXISTS public.whatsapp_inbox_secrets (
  inbox_id UUID PRIMARY KEY REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  evolution_api_key TEXT,
  webhook_secret TEXT,
  meta_app_secret TEXT,
  meta_waba_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_inbox_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_inbox_secrets FROM anon, authenticated;
ALTER TABLE public.whatsapp_inbox_secrets
  ADD COLUMN IF NOT EXISTS meta_app_secret TEXT,
  ADD COLUMN IF NOT EXISTS meta_waba_id TEXT;
ALTER TABLE public.whatsapp_inboxes ALTER COLUMN evolution_api_key DROP NOT NULL;
INSERT INTO public.whatsapp_inbox_secrets (inbox_id, evolution_api_key, webhook_secret)
SELECT id, evolution_api_key, webhook_secret FROM public.whatsapp_inboxes
ON CONFLICT (inbox_id) DO NOTHING;
