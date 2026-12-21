-- Lista de espera de produto sem estoque (WhatsApp). Rode no SQL Editor do Supabase (sbnexuspro).
CREATE TABLE IF NOT EXISTS public.whatsapp_product_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID,
  inbox_id UUID REFERENCES public.whatsapp_inboxes(id) ON DELETE SET NULL,
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  contact_name TEXT,
  contact_phone TEXT,
  sku TEXT NOT NULL,
  product_name TEXT,
  quantity INT NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','notified','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at TIMESTAMPTZ,
  UNIQUE (conversation_id, sku)
);
CREATE INDEX IF NOT EXISTS whatsapp_product_waitlist_status_idx ON public.whatsapp_product_waitlist(status, sku);
ALTER TABLE public.whatsapp_product_waitlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_product_waitlist FROM anon;
DROP POLICY IF EXISTS waitlist_read ON public.whatsapp_product_waitlist;
CREATE POLICY waitlist_read ON public.whatsapp_product_waitlist FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()));
DROP POLICY IF EXISTS waitlist_admin_write ON public.whatsapp_product_waitlist;
CREATE POLICY waitlist_admin_write ON public.whatsapp_product_waitlist FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')));

-- Aviso automático a cada 15 min (só se pg_cron/pg_net existirem; senão agende a função whatsapp-waitlist-notify por outro meio).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('whatsapp-waitlist-notify-15min', '*/15 * * * *', $c$
      SELECT net.http_post(
        url := current_setting('app.settings.supabase_url', true) || '/functions/v1/whatsapp-waitlist-notify',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb);
    $c$);
  ELSE
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende whatsapp-waitlist-notify a cada 15 min por outro meio.';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
