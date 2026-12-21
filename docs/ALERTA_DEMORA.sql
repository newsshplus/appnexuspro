-- Alerta de demora na hora: cliente esperando resposta humana além do limite (horário comercial).
CREATE TABLE IF NOT EXISTS public.whatsapp_slow_reply_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  assigned_to UUID NOT NULL,
  inbound_at TIMESTAMPTZ NOT NULL,
  waited_minutes INT NOT NULL,
  contact_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, inbound_at)
);
CREATE INDEX IF NOT EXISTS whatsapp_slow_reply_alerts_owner_idx ON public.whatsapp_slow_reply_alerts(assigned_to, created_at DESC);
ALTER TABLE public.whatsapp_slow_reply_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_slow_reply_alerts FROM anon;
DROP POLICY IF EXISTS slow_reply_alerts_read ON public.whatsapp_slow_reply_alerts;
CREATE POLICY slow_reply_alerts_read ON public.whatsapp_slow_reply_alerts FOR SELECT TO authenticated
  USING (assigned_to = auth.uid()
         OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('whatsapp-slow-reply-2min', '*/2 * * * *', $c$
      SELECT net.http_post(url := current_setting('app.settings.supabase_url', true) || '/functions/v1/whatsapp-slow-reply-alert',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb);
    $c$);
  ELSE
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende whatsapp-slow-reply-alert a cada 2 min por outro meio.';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
