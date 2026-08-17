
CREATE TABLE public.credit_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('cpf','cnpj')),
  document_number TEXT NOT NULL,
  company_name TEXT,
  score INTEGER,
  verdict TEXT NOT NULL CHECK (verdict IN ('aprovado','aprovado_com_ressalvas','reprovado')),
  situacao_cadastral TEXT,
  capital_social NUMERIC,
  reclame_aqui_nota NUMERIC,
  reclame_aqui_total INTEGER,
  ai_analysis TEXT,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.credit_analyses TO authenticated;
GRANT ALL ON public.credit_analyses TO service_role;

ALTER TABLE public.credit_analyses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view own analyses" ON public.credit_analyses
  FOR SELECT TO authenticated
  USING (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Users insert own analyses" ON public.credit_analyses
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

CREATE POLICY "Users update own analyses" ON public.credit_analyses
  FOR UPDATE TO authenticated
  USING (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Users delete own analyses" ON public.credit_analyses
  FOR DELETE TO authenticated
  USING (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER trg_credit_analyses_updated_at
  BEFORE UPDATE ON public.credit_analyses
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_credit_analyses_created_by ON public.credit_analyses(created_by, created_at DESC);
CREATE INDEX idx_credit_analyses_document ON public.credit_analyses(document_number);
