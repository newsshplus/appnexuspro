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
