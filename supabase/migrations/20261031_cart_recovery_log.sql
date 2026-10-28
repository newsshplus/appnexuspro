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
