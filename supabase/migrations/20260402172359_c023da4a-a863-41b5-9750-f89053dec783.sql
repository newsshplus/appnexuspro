
-- Table for credit score records
CREATE TABLE public.credit_scores (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  document_type TEXT NOT NULL DEFAULT 'cpf',
  document_number TEXT NOT NULL,
  company_name TEXT,
  score INTEGER DEFAULT 0,
  risk_level TEXT DEFAULT 'medio',
  ai_analysis TEXT,
  requested_amount NUMERIC DEFAULT 0,
  entry_percentage NUMERIC DEFAULT 0,
  payment_method TEXT,
  installments INTEGER DEFAULT 1,
  attachments JSONB DEFAULT '[]'::jsonb,
  cnpj_data JSONB,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.credit_scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own credit scores" ON public.credit_scores
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE POLICY "Users can insert own credit scores" ON public.credit_scores
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update own credit scores" ON public.credit_scores
  FOR UPDATE TO authenticated USING (user_id = auth.uid());

CREATE POLICY "Users can delete own credit scores" ON public.credit_scores
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Admins can see all
CREATE POLICY "Admins can view all credit scores" ON public.credit_scores
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
