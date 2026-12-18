-- DISPARO EM MASSA DE WHATSAPP — rode no SQL Editor do Supabase (sbnexuspro).
CREATE TABLE IF NOT EXISTS public.whatsapp_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inbox_id UUID NOT NULL REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','paused','done','cancelled')),
  start_hour INT NOT NULL DEFAULT 9 CHECK (start_hour BETWEEN 0 AND 23),
  end_hour INT NOT NULL DEFAULT 18 CHECK (end_hour BETWEEN 1 AND 24),
  per_run INT NOT NULL DEFAULT 15 CHECK (per_run BETWEEN 1 AND 50),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.whatsapp_broadcast_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id UUID NOT NULL REFERENCES public.whatsapp_broadcasts(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  error TEXT,
  sent_at TIMESTAMPTZ,
  UNIQUE (broadcast_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_wbr_pending ON public.whatsapp_broadcast_recipients(broadcast_id, status);
CREATE TABLE IF NOT EXISTS public.whatsapp_optouts (
  phone TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.whatsapp_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_broadcast_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_optouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wb_staff ON public.whatsapp_broadcasts;
CREATE POLICY wb_staff ON public.whatsapp_broadcasts FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente','marketing')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente','marketing')));
DROP POLICY IF EXISTS wbr_staff ON public.whatsapp_broadcast_recipients;
CREATE POLICY wbr_staff ON public.whatsapp_broadcast_recipients FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente','marketing')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente','marketing')));
DROP POLICY IF EXISTS wo_staff ON public.whatsapp_optouts;
CREATE POLICY wo_staff ON public.whatsapp_optouts FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente','marketing')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente','marketing')));
