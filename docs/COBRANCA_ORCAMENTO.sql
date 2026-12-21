-- Cobrança de orçamento esquecido: registra a cobrança enviada (uma por proposta) e agenda a varredura.
CREATE TABLE IF NOT EXISTS public.pdv_quote_chases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE,
  conversation_id UUID REFERENCES public.whatsapp_conversations(id) ON DELETE SET NULL,
  contact_phone TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.pdv_quote_chases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pdv_quote_chases FROM anon;
DROP POLICY IF EXISTS pdv_quote_chases_read ON public.pdv_quote_chases;
CREATE POLICY pdv_quote_chases_read ON public.pdv_quote_chases FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('pdv-quote-chase-30min', '*/30 * * * *', $c$
      SELECT net.http_post(url := current_setting('app.settings.supabase_url', true) || '/functions/v1/pdv-quote-chase',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb);
    $c$);
  ELSE
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende pdv-quote-chase a cada 30 min por outro meio.';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
