-- Histórico de alterações da política de crédito (system_settings.credit_policy_config).
CREATE TABLE IF NOT EXISTS public.credit_policy_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  changed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_email TEXT,
  config JSONB NOT NULL,
  previous_config JSONB,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.credit_policy_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.credit_policy_history TO authenticated;
GRANT ALL ON public.credit_policy_history TO service_role;
DROP POLICY IF EXISTS credit_policy_history_select ON public.credit_policy_history;
DROP POLICY IF EXISTS credit_policy_history_insert ON public.credit_policy_history;
CREATE POLICY credit_policy_history_select ON public.credit_policy_history FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'));
CREATE POLICY credit_policy_history_insert ON public.credit_policy_history FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin') AND changed_by = auth.uid());
