-- Etapa 7/9: eventos operacionais e métricas do WhatsApp.
ALTER TABLE public.whatsapp_bot_runs
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS model TEXT,
  ADD COLUMN IF NOT EXISTS confidence NUMERIC(4,3),
  ADD COLUMN IF NOT EXISTS input_tokens INTEGER,
  ADD COLUMN IF NOT EXISTS output_tokens INTEGER,
  ADD COLUMN IF NOT EXISTS duration_ms BIGINT;

CREATE TABLE IF NOT EXISTS public.whatsapp_metric_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  inbox_id UUID NOT NULL REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.whatsapp_messages(id) ON DELETE SET NULL,
  bot_run_id UUID REFERENCES public.whatsapp_bot_runs(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  provider TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'inbound_received', 'bot_started', 'bot_sent', 'bot_handoff', 'bot_failed',
    'human_sent', 'message_sent', 'message_delivered', 'message_read', 'message_failed',
    'handoff_requested', 'handoff_accepted', 'handoff_resumed'
  )),
  event_key TEXT NOT NULL UNIQUE,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_metric_events_org_time
  ON public.whatsapp_metric_events(organization_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_metric_events_inbox_time
  ON public.whatsapp_metric_events(inbox_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_metric_events_type_time
  ON public.whatsapp_metric_events(event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_metric_events_conversation
  ON public.whatsapp_metric_events(conversation_id, occurred_at DESC);

ALTER TABLE public.whatsapp_metric_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read metrics for accessible WhatsApp inboxes" ON public.whatsapp_metric_events;
CREATE POLICY "Users can read metrics for accessible WhatsApp inboxes"
  ON public.whatsapp_metric_events FOR SELECT TO authenticated
  USING (
    public.app_is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.whatsapp_inbox_permissions p
      WHERE p.inbox_id = whatsapp_metric_events.inbox_id
        AND p.user_id = auth.uid()
    )
  );
REVOKE ALL ON public.whatsapp_metric_events FROM anon;
GRANT SELECT ON public.whatsapp_metric_events TO authenticated;
GRANT ALL ON public.whatsapp_metric_events TO service_role;

CREATE OR REPLACE FUNCTION public.capture_whatsapp_handoff_metric()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_type TEXT;
BEGIN
  v_event_type := CASE NEW.event_type
    WHEN 'requested' THEN 'handoff_requested'
    WHEN 'accepted' THEN 'handoff_accepted'
    WHEN 'resumed' THEN 'handoff_resumed'
    ELSE NULL
  END;
  IF v_event_type IS NOT NULL THEN
    INSERT INTO public.whatsapp_metric_events (
      organization_id, inbox_id, conversation_id, bot_run_id, actor_user_id,
      event_type, event_key, occurred_at, metadata
    ) VALUES (
      NEW.organization_id, NEW.inbox_id, NEW.conversation_id, NEW.bot_run_id, NEW.actor_user_id,
      v_event_type, 'handoff:' || NEW.id::text, NEW.created_at,
      jsonb_build_object('reason', LEFT(COALESCE(NEW.reason, ''), 500))
    ) ON CONFLICT (event_key) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_capture_whatsapp_handoff_metric ON public.whatsapp_handoff_events;
CREATE TRIGGER trg_capture_whatsapp_handoff_metric
  AFTER INSERT ON public.whatsapp_handoff_events
  FOR EACH ROW EXECUTE FUNCTION public.capture_whatsapp_handoff_metric();
