-- Chat de vendas com IA para o site (Magento/Hyvä). Widget por <script> + Edge Function pública `site-chat`.
CREATE TABLE IF NOT EXISTS public.site_chat_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  public_key text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT true,
  allowed_origins text[] NOT NULL DEFAULT '{}',
  title text NOT NULL DEFAULT 'Fale com a gente',
  subtitle text NOT NULL DEFAULT 'Consultor de vendas com IA',
  primary_color text NOT NULL DEFAULT '#0b2a5b',
  position text NOT NULL DEFAULT 'right' CHECK (position IN ('right','left')),
  greeting text NOT NULL DEFAULT 'Olá! Sou o consultor virtual. Posso ajudar a encontrar o produto certo, consultar preço e estoque e montar seu carrinho.',
  system_prompt text,
  organization_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.site_chat_sessions (
  id uuid PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.site_chat_stores(id) ON DELETE CASCADE,
  contact_email text,
  cart jsonb NOT NULL DEFAULT '[]'::jsonb,
  checkout_order_id uuid,
  page_url text,
  messages_count integer NOT NULL DEFAULT 0,
  handoff boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.site_chat_messages (
  id bigserial PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.site_chat_sessions(id) ON DELETE CASCADE,
  store_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS site_chat_messages_session_idx ON public.site_chat_messages(session_id, id);
CREATE INDEX IF NOT EXISTS site_chat_sessions_store_idx ON public.site_chat_sessions(store_id, last_at DESC);

ALTER TABLE public.site_chat_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_chat_stores, public.site_chat_sessions, public.site_chat_messages FROM anon;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='site_chat_stores' AND policyname='site_chat_stores_admin') THEN
    CREATE POLICY site_chat_stores_admin ON public.site_chat_stores FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text = 'admin'))
      WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text = 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='site_chat_sessions' AND policyname='site_chat_sessions_admin') THEN
    CREATE POLICY site_chat_sessions_admin ON public.site_chat_sessions FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text = 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='site_chat_messages' AND policyname='site_chat_messages_admin') THEN
    CREATE POLICY site_chat_messages_admin ON public.site_chat_messages FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text = 'admin'));
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
