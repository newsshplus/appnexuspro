-- Etapa 3/9: base segura para atendimento autónomo por caixa.
ALTER TABLE public.whatsapp_inboxes
  ADD COLUMN IF NOT EXISTS bot_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS bot_system_prompt TEXT;

ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS bot_paused_until TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.whatsapp_bot_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inbox_id UUID NOT NULL REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  inbound_message_id UUID NOT NULL REFERENCES public.whatsapp_messages(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'sent', 'handoff', 'skipped', 'failed')),
  handoff_reason TEXT,
  response_message_id UUID REFERENCES public.whatsapp_messages(id) ON DELETE SET NULL,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT whatsapp_bot_runs_inbound_unique UNIQUE (inbound_message_id)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_bot_runs_inbox_created
  ON public.whatsapp_bot_runs(inbox_id, created_at DESC);

ALTER TABLE public.whatsapp_bot_runs ENABLE ROW LEVEL SECURITY;
-- Sem políticas para utilizadores: apenas Edge Functions com service role podem ler/gravar execuções.
