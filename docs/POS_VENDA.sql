-- Pós-venda: pesquisa de satisfação (nota 1-5) por WhatsApp alguns dias depois do pedido.
CREATE TABLE IF NOT EXISTS public.whatsapp_postsale_surveys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  inbox_id UUID REFERENCES public.whatsapp_inboxes(id) ON DELETE SET NULL,
  contact_phone TEXT,
  contact_name TEXT,
  order_value NUMERIC,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','awaiting_comment','answered','expired')),
  rating INT CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS whatsapp_postsale_conv_idx ON public.whatsapp_postsale_surveys(conversation_id, status);
CREATE INDEX IF NOT EXISTS whatsapp_postsale_sent_idx ON public.whatsapp_postsale_surveys(sent_at DESC);
ALTER TABLE public.whatsapp_postsale_surveys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_postsale_surveys FROM anon;
DROP POLICY IF EXISTS postsale_read ON public.whatsapp_postsale_surveys;
CREATE POLICY postsale_read ON public.whatsapp_postsale_surveys FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('whatsapp-postsale-30min', '*/30 * * * *', $c$
      SELECT net.http_post(url := current_setting('app.settings.supabase_url', true) || '/functions/v1/whatsapp-postsale',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb);
    $c$);
  ELSE
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende whatsapp-postsale a cada 30 min por outro meio.';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
