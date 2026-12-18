-- Credenciais da aplicação Mercado Livre guardadas no Supabase (só service role).
CREATE TABLE IF NOT EXISTS public.meli_app_config (
  id integer PRIMARY KEY CHECK (id = 1),
  app_id text,
  app_secret text,
  redirect_uri text,
  token_key text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.meli_app_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meli_app_config FROM anon, authenticated;
