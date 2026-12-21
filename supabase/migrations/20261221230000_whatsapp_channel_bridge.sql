-- Ponte de canal: lead que veio pela API oficial (Meta) continua as etapas automáticas pelo número direto (não oficial).
CREATE TABLE IF NOT EXISTS public.whatsapp_channel_bridges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_tail TEXT NOT NULL UNIQUE,
  official_inbox_id UUID REFERENCES public.whatsapp_inboxes(id) ON DELETE SET NULL,
  direct_inbox_id UUID REFERENCES public.whatsapp_inboxes(id) ON DELETE SET NULL,
  direct_conversation_id UUID REFERENCES public.whatsapp_conversations(id) ON DELETE SET NULL,
  contact_name TEXT,
  introduced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.whatsapp_channel_bridges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_channel_bridges FROM anon;
DROP POLICY IF EXISTS channel_bridges_read ON public.whatsapp_channel_bridges;
CREATE POLICY channel_bridges_read ON public.whatsapp_channel_bridges FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')));
NOTIFY pgrst, 'reload schema';
