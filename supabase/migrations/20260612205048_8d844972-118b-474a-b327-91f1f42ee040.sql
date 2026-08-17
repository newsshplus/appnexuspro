CREATE TABLE public.reclame_aqui_complaints (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  company_query TEXT NOT NULL,
  company_slug TEXT,
  company_name TEXT,
  source TEXT NOT NULL,
  year INTEGER,
  stats JSONB DEFAULT '{}'::jsonb,
  complaints JSONB DEFAULT '[]'::jsonb,
  raw_meta JSONB DEFAULT '{}'::jsonb,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ra_complaints_query ON public.reclame_aqui_complaints (company_query, year, source, fetched_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclame_aqui_complaints TO authenticated;
GRANT ALL ON public.reclame_aqui_complaints TO service_role;
ALTER TABLE public.reclame_aqui_complaints ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can read RA cache" ON public.reclame_aqui_complaints FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated can write RA cache" ON public.reclame_aqui_complaints FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated can update RA cache" ON public.reclame_aqui_complaints FOR UPDATE TO authenticated USING (true) WITH CHECK (true);