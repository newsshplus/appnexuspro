-- Exceções de política autorizadas por administrador (valem 30 dias para o documento).
CREATE TABLE IF NOT EXISTS public.credit_policy_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_number TEXT NOT NULL,
  rule_code TEXT NOT NULL,
  reason TEXT NOT NULL,
  authorized_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  authorized_by_email TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_credit_policy_exceptions_doc ON public.credit_policy_exceptions (document_number, expires_at DESC);
ALTER TABLE public.credit_policy_exceptions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.credit_policy_exceptions TO authenticated;
GRANT ALL ON public.credit_policy_exceptions TO service_role;
DROP POLICY IF EXISTS credit_policy_exceptions_select ON public.credit_policy_exceptions;
DROP POLICY IF EXISTS credit_policy_exceptions_insert ON public.credit_policy_exceptions;
CREATE POLICY credit_policy_exceptions_select ON public.credit_policy_exceptions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'));
CREATE POLICY credit_policy_exceptions_insert ON public.credit_policy_exceptions FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin') AND authorized_by = auth.uid());
