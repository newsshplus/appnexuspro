
-- Transportadoras catalog table
CREATE TABLE public.transportadoras_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.transportadoras_catalog ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read transportadoras_catalog" ON public.transportadoras_catalog
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins can manage transportadoras_catalog" ON public.transportadoras_catalog
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- Add valor_cotacao to freight_records
ALTER TABLE public.freight_records ADD COLUMN IF NOT EXISTS valor_cotacao numeric DEFAULT 0;
