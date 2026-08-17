
CREATE TABLE public.sales_validations (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  numero_pedido TEXT NOT NULL UNIQUE,
  validated_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  validated_by_email TEXT,
  validated_by_name TEXT,
  validated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note TEXT
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales_validations TO authenticated;
GRANT ALL ON public.sales_validations TO service_role;
ALTER TABLE public.sales_validations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can read validations" ON public.sales_validations FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated can insert validations" ON public.sales_validations FOR INSERT TO authenticated WITH CHECK (auth.uid() = validated_by);
CREATE POLICY "Validator or admin can delete" ON public.sales_validations FOR DELETE TO authenticated USING (auth.uid() = validated_by OR public.has_role(auth.uid(), 'admin'));
