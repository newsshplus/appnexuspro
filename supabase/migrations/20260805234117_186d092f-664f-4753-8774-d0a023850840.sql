ALTER TABLE public.commission_rates
  ADD COLUMN IF NOT EXISTS tier_mode text NOT NULL DEFAULT 'pct';

CREATE TABLE IF NOT EXISTS public.collective_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  canal text NOT NULL DEFAULT '',
  mes integer NOT NULL,
  ano integer NOT NULL,
  meta_valor numeric NOT NULL DEFAULT 0,
  tier_mode text NOT NULL DEFAULT 'pct',
  tier_start numeric NOT NULL DEFAULT 0,
  tier_media numeric NOT NULL DEFAULT 0,
  tier_top numeric NOT NULL DEFAULT 0,
  tier_bonus numeric NOT NULL DEFAULT 0,
  membros text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (nome, canal, mes, ano)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.collective_goals TO authenticated;
GRANT ALL ON public.collective_goals TO service_role;

ALTER TABLE public.collective_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view collective goals"
  ON public.collective_goals FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins can insert collective goals"
  ON public.collective_goals FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update collective goals"
  ON public.collective_goals FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can delete collective goals"
  ON public.collective_goals FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER update_collective_goals_updated_at
  BEFORE UPDATE ON public.collective_goals
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();