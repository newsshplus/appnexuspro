
-- Seller goals table (configurable per vendor per month)
CREATE TABLE public.seller_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendedor TEXT NOT NULL,
  mes INTEGER NOT NULL CHECK (mes >= 1 AND mes <= 12),
  ano INTEGER NOT NULL,
  meta_valor NUMERIC NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (vendedor, mes, ano)
);

ALTER TABLE public.seller_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow authenticated read seller_goals" ON public.seller_goals
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins can manage seller_goals" ON public.seller_goals
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Commission rates table (per vendor + channel)
CREATE TABLE public.commission_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendedor TEXT NOT NULL,
  canal TEXT NOT NULL DEFAULT '',
  percentual NUMERIC NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (vendedor, canal)
);

ALTER TABLE public.commission_rates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow authenticated read commission_rates" ON public.commission_rates
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins can manage commission_rates" ON public.commission_rates
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
