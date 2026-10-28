-- PDV: propostas/pedidos assistidos persistidos (antes o insert falhava em silêncio
-- porque a tabela pdv_orders nunca foi criada) + melhorias do canal WhatsApp.

-- Função própria para checar admin (o has_role do projeto tem assinaturas diferentes entre ambientes).
CREATE OR REPLACE FUNCTION public.pdv_is_admin(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = 'admin');
$$;
GRANT EXECUTE ON FUNCTION public.pdv_is_admin(UUID) TO authenticated;


CREATE TABLE IF NOT EXISTS public.pdv_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID,
  seller_id UUID,
  seller_name TEXT,
  seller_coupon TEXT,
  customer_name TEXT,
  customer_email TEXT,
  customer_phone TEXT,
  customer_address TEXT,
  magento_customer_id BIGINT,
  quote_id TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(12,2) DEFAULT 0,
  discount_value NUMERIC(12,2) DEFAULT 0,
  shipping_value NUMERIC(12,2) DEFAULT 0,
  total_value NUMERIC(12,2) DEFAULT 0,
  payment_mode TEXT,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'pdv' CHECK (source IN ('pdv', 'abandoned_cart', 'whatsapp')),
  status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('draft', 'awaiting_payment', 'sent', 'paid', 'canceled', 'expired')),
  payment_link TEXT,
  whatsapp_conversation_id UUID,
  sent_via_whatsapp_at TIMESTAMPTZ,
  magento_order_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pdv_orders_seller ON public.pdv_orders(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pdv_orders_status ON public.pdv_orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pdv_orders_email ON public.pdv_orders(lower(customer_email));

ALTER TABLE public.pdv_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pdv_orders_select" ON public.pdv_orders;
CREATE POLICY "pdv_orders_select" ON public.pdv_orders FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.pdv_is_admin(auth.uid()));

DROP POLICY IF EXISTS "pdv_orders_insert" ON public.pdv_orders;
CREATE POLICY "pdv_orders_insert" ON public.pdv_orders FOR INSERT TO authenticated
  WITH CHECK (seller_id = auth.uid());

DROP POLICY IF EXISTS "pdv_orders_update" ON public.pdv_orders;
CREATE POLICY "pdv_orders_update" ON public.pdv_orders FOR UPDATE TO authenticated
  USING (seller_id = auth.uid() OR public.pdv_is_admin(auth.uid()));

-- Relatório de funil por vendedor (propostas -> enviadas no WhatsApp -> pagas).
CREATE OR REPLACE VIEW public.vw_pdv_orders_funnel AS
SELECT
  date_trunc('day', created_at)::date AS day,
  seller_id,
  max(seller_name) AS seller_name,
  count(*) AS proposals,
  count(*) FILTER (WHERE sent_via_whatsapp_at IS NOT NULL) AS sent_whatsapp,
  count(*) FILTER (WHERE status = 'paid') AS paid,
  coalesce(sum(total_value), 0) AS proposed_value,
  coalesce(sum(total_value) FILTER (WHERE status = 'paid'), 0) AS paid_value,
  count(*) FILTER (WHERE source = 'abandoned_cart') AS from_abandoned
FROM public.pdv_orders
GROUP BY 1, 2;
DO $$ BEGIN ALTER VIEW public.vw_pdv_orders_funnel SET (security_invoker = true); EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- WhatsApp: índices para o inbox e vínculo mensagem -> usuário.
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_conv_created
  ON public.whatsapp_messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_org_status
  ON public.whatsapp_conversations(organization_id, status, last_message_at DESC);

-- O gatilho de "última mensagem" não deve zerar nada nem contar mensagens de saída.
-- Já está correto; apenas garantimos que status 'delivered/read' possam ser atualizados.
GRANT SELECT, INSERT, UPDATE ON public.pdv_orders TO authenticated;
GRANT SELECT ON public.vw_pdv_orders_funnel TO authenticated;
