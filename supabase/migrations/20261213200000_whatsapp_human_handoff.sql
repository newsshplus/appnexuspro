-- Etapa 6/9: transferência explícita entre o assistente e o atendimento humano.
ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS handoff_status TEXT NOT NULL DEFAULT 'none'
    CHECK (handoff_status IN ('none', 'pending', 'accepted', 'resolved')),
  ADD COLUMN IF NOT EXISTS handoff_reason TEXT,
  ADD COLUMN IF NOT EXISTS handoff_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS handoff_resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS handoff_resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_handoff
  ON public.whatsapp_conversations(inbox_id, handoff_status, handoff_requested_at DESC);

CREATE TABLE IF NOT EXISTS public.whatsapp_handoff_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  inbox_id UUID NOT NULL REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  bot_run_id UUID REFERENCES public.whatsapp_bot_runs(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('requested', 'accepted', 'resumed')),
  reason TEXT,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_handoff_events_conversation
  ON public.whatsapp_handoff_events(conversation_id, created_at DESC);

ALTER TABLE public.whatsapp_handoff_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users can read WhatsApp handoff events" ON public.whatsapp_handoff_events;
CREATE POLICY "Authenticated users can read WhatsApp handoff events"
  ON public.whatsapp_handoff_events FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated users can create WhatsApp handoff events" ON public.whatsapp_handoff_events;
CREATE POLICY "Authenticated users can create WhatsApp handoff events"
  ON public.whatsapp_handoff_events FOR INSERT TO authenticated WITH CHECK (true);
GRANT SELECT, INSERT ON public.whatsapp_handoff_events TO authenticated;
GRANT ALL ON public.whatsapp_handoff_events TO service_role;
