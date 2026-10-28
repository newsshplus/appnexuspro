-- ==============================================================
-- Cole TUDO no Supabase > SQL Editor e clique em Run.
-- Seguro rodar mais de uma vez (idempotente). Não depende de has_role.
-- ==============================================================

-- >>> supabase/migrations/20261028_pdv_orders_whatsapp_improvements.sql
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

-- >>> supabase/migrations/20261028b_rename_store_mapping_column.sql
-- Renomeia a coluna de mapeamento de loja (remove o nome do antigo provedor).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE column_name = 'lovable_store_id' AND table_schema = 'public') THEN
    EXECUTE (
      SELECT format('ALTER TABLE public.%I RENAME COLUMN lovable_store_id TO next_store_id', table_name)
      FROM information_schema.columns WHERE column_name = 'lovable_store_id' AND table_schema = 'public' LIMIT 1
    );
  END IF;
END $$;

-- >>> supabase/migrations/20261029_pdv_discount_requests.sql
-- Fluxo de aprovação de desconto do PDV: vendedor solicita, admin libera pelo sistema.

-- Função própria para checar admin (o has_role do projeto tem assinaturas diferentes entre ambientes).
CREATE OR REPLACE FUNCTION public.pdv_is_admin(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = 'admin');
$$;
GRANT EXECUTE ON FUNCTION public.pdv_is_admin(UUID) TO authenticated;


CREATE TABLE IF NOT EXISTS public.pdv_discount_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by UUID NOT NULL,
  seller_name TEXT,
  customer_name TEXT,
  payment_mode TEXT,                       -- 'vista' | 'prazo'
  max_allowed_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  requested_pct NUMERIC(5,2) NOT NULL DEFAULT 0,   -- maior % pedido
  total_value NUMERIC(12,2) DEFAULT 0,
  items JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{sku,name,quantity,unit_price,discount_pct,margin_pct,reason}]
  reason TEXT,                             -- justificativa do vendedor
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','canceled')),
  approved_items JSONB,                    -- {sku: pct máximo liberado}
  decided_by UUID,
  decided_by_name TEXT,
  decided_at TIMESTAMPTZ,
  decision_note TEXT,
  expires_at TIMESTAMPTZ,                  -- validade da liberação
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pdv_disc_req_status ON public.pdv_discount_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pdv_disc_req_user ON public.pdv_discount_requests(requested_by, created_at DESC);

ALTER TABLE public.pdv_discount_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pdv_disc_req_select" ON public.pdv_discount_requests;
CREATE POLICY "pdv_disc_req_select" ON public.pdv_discount_requests FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.pdv_is_admin(auth.uid()));

DROP POLICY IF EXISTS "pdv_disc_req_insert" ON public.pdv_discount_requests;
CREATE POLICY "pdv_disc_req_insert" ON public.pdv_discount_requests FOR INSERT TO authenticated
  WITH CHECK (requested_by = auth.uid() AND status = 'pending' AND decided_by IS NULL AND approved_items IS NULL);

-- Vendedor só pode cancelar o próprio pedido pendente; nunca aprovar.
DROP POLICY IF EXISTS "pdv_disc_req_seller_cancel" ON public.pdv_discount_requests;
CREATE POLICY "pdv_disc_req_seller_cancel" ON public.pdv_discount_requests FOR UPDATE TO authenticated
  USING (requested_by = auth.uid() AND status = 'pending')
  WITH CHECK (requested_by = auth.uid() AND status = 'canceled');

DROP POLICY IF EXISTS "pdv_disc_req_admin_update" ON public.pdv_discount_requests;
CREATE POLICY "pdv_disc_req_admin_update" ON public.pdv_discount_requests FOR UPDATE TO authenticated
  USING (public.pdv_is_admin(auth.uid()))
  WITH CHECK (public.pdv_is_admin(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON public.pdv_discount_requests TO authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.pdv_discount_requests;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

-- Teto padrão de desconto do vendedor (o admin altera na aba Aprovações).
INSERT INTO public.system_settings (key, value)
VALUES ('pdv_max_discount_percent', '2')
ON CONFLICT (key) DO NOTHING;

-- Qualquer usuário logado lê o teto (system_settings pode ter RLS restritiva).
CREATE OR REPLACE FUNCTION public.get_pdv_max_discount()
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT NULLIF(value, '')::numeric FROM public.system_settings WHERE key = 'pdv_max_discount_percent' LIMIT 1), 2);
$$;
GRANT EXECUTE ON FUNCTION public.get_pdv_max_discount() TO authenticated;

-- Só admin altera o teto.
CREATE OR REPLACE FUNCTION public.set_pdv_max_discount(_pct NUMERIC)
RETURNS NUMERIC LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.pdv_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores podem alterar o teto de desconto'; END IF;
  IF _pct < 0 OR _pct > 100 THEN RAISE EXCEPTION 'Percentual inválido'; END IF;
  INSERT INTO public.system_settings (key, value, updated_at) VALUES ('pdv_max_discount_percent', _pct::text, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  RETURN _pct;
END $$;
GRANT EXECUTE ON FUNCTION public.set_pdv_max_discount(NUMERIC) TO authenticated;

-- >>> supabase/migrations/20261030_whatsapp_realtime_publication.sql
-- A caixa de entrada escuta whatsapp_messages em tempo real; sem a tabela na publicação
-- as mensagens novas só apareciam após recarregar a página.
DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.whatsapp_messages;
  EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.whatsapp_conversations;
  EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL; END;
END $$;

-- >>> supabase/migrations/20261031_cart_recovery_log.sql
-- Registro de cada contato de recuperação de carrinho (base da atribuição de receita recuperada).

-- Função própria para checar admin (o has_role do projeto tem assinaturas diferentes entre ambientes).
CREATE OR REPLACE FUNCTION public.pdv_is_admin(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = 'admin');
$$;
GRANT EXECUTE ON FUNCTION public.pdv_is_admin(UUID) TO authenticated;

CREATE TABLE IF NOT EXISTS public.cart_recovery_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID,
  magento_quote_id TEXT,
  user_id UUID NOT NULL,
  seller_name TEXT,
  customer_name TEXT,
  customer_email TEXT,
  phone TEXT,
  cart_value NUMERIC(12,2) DEFAULT 0,
  priority_score INTEGER,
  message TEXT,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  conversation_id UUID,
  inbox_id UUID,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cart_recovery_cart ON public.cart_recovery_log(cart_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_cart_recovery_user ON public.cart_recovery_log(user_id, sent_at DESC);

ALTER TABLE public.cart_recovery_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cart_recovery_select" ON public.cart_recovery_log;
CREATE POLICY "cart_recovery_select" ON public.cart_recovery_log FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.pdv_is_admin(auth.uid()));

DROP POLICY IF EXISTS "cart_recovery_insert" ON public.cart_recovery_log;
CREATE POLICY "cart_recovery_insert" ON public.cart_recovery_log FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT ON public.cart_recovery_log TO authenticated;
