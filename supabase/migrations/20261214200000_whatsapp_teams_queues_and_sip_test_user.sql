-- Equipas, sectores e filas de atendimento WhatsApp.
CREATE TABLE IF NOT EXISTS public.whatsapp_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
  inbox_id UUID REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  routing_keywords TEXT[] NOT NULL DEFAULT '{}',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, inbox_id, name)
);
CREATE INDEX IF NOT EXISTS whatsapp_teams_route_idx ON public.whatsapp_teams(inbox_id, is_active, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_teams_one_default_per_inbox_idx
  ON public.whatsapp_teams(COALESCE(inbox_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE is_default;
CREATE TABLE IF NOT EXISTS public.whatsapp_team_members (
  team_id UUID NOT NULL REFERENCES public.whatsapp_teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (team_id, user_id)
);
ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS assigned_team_id UUID REFERENCES public.whatsapp_teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS whatsapp_conversations_team_queue_idx
  ON public.whatsapp_conversations(assigned_team_id, handoff_status, last_message_at DESC);
ALTER TABLE public.whatsapp_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_team_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS whatsapp_teams_read ON public.whatsapp_teams;
CREATE POLICY whatsapp_teams_read ON public.whatsapp_teams FOR SELECT TO authenticated
  USING (public.app_is_admin(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.whatsapp_team_members m WHERE m.team_id = id AND m.user_id = auth.uid() AND m.is_active
  ));
DROP POLICY IF EXISTS whatsapp_teams_admin ON public.whatsapp_teams;
CREATE POLICY whatsapp_teams_admin ON public.whatsapp_teams FOR ALL TO authenticated
  USING (public.app_is_admin(auth.uid())) WITH CHECK (public.app_is_admin(auth.uid()));
DROP POLICY IF EXISTS whatsapp_team_members_read ON public.whatsapp_team_members;
CREATE POLICY whatsapp_team_members_read ON public.whatsapp_team_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_is_admin(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.whatsapp_team_members mine WHERE mine.team_id = whatsapp_team_members.team_id AND mine.user_id = auth.uid() AND mine.is_active
  ));
DROP POLICY IF EXISTS whatsapp_team_members_admin ON public.whatsapp_team_members;
CREATE POLICY whatsapp_team_members_admin ON public.whatsapp_team_members FOR ALL TO authenticated
  USING (public.app_is_admin(auth.uid())) WITH CHECK (public.app_is_admin(auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_teams, public.whatsapp_team_members TO authenticated;
GRANT ALL ON public.whatsapp_teams, public.whatsapp_team_members TO service_role;
CREATE OR REPLACE FUNCTION public.route_whatsapp_conversation_team(_inbox_id UUID, _message TEXT)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_team UUID;
BEGIN
  SELECT t.id INTO v_team
  FROM public.whatsapp_teams t
  WHERE t.is_active
    AND (t.inbox_id = _inbox_id OR t.inbox_id IS NULL)
    AND EXISTS (
      SELECT 1 FROM public.whatsapp_team_members m
      WHERE m.team_id = t.id AND m.is_active
    )
    AND EXISTS (
      SELECT 1 FROM unnest(t.routing_keywords) k
      WHERE length(btrim(k)) > 0 AND lower(coalesce(_message,'')) LIKE '%' || lower(btrim(k)) || '%'
    )
  ORDER BY (t.inbox_id = _inbox_id) DESC, t.sort_order, t.created_at
  LIMIT 1;
  IF v_team IS NULL THEN
    SELECT t.id INTO v_team
    FROM public.whatsapp_teams t
    WHERE t.is_active AND t.is_default
      AND (t.inbox_id = _inbox_id OR t.inbox_id IS NULL)
      AND EXISTS (SELECT 1 FROM public.whatsapp_team_members m WHERE m.team_id=t.id AND m.is_active)
    ORDER BY (t.inbox_id = _inbox_id) DESC, t.sort_order, t.created_at
    LIMIT 1;
  END IF;
  RETURN v_team;
END;
$$;
REVOKE ALL ON FUNCTION public.route_whatsapp_conversation_team(UUID,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.route_whatsapp_conversation_team(UUID,TEXT) TO service_role;

-- Permite ao administrador disponibilizar a própria conta como vendedor de teste SIP,
-- preservando qualquer papel de administrador já existente.
CREATE OR REPLACE FUNCTION public.nexuspro_add_self_as_sip_test_seller()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_uid UUID := auth.uid(); v_name TEXT;
BEGIN
  IF NOT public.app_is_admin(v_uid) THEN RAISE EXCEPTION 'Apenas administradores podem preparar o utilizador de teste'; END IF;
  SELECT COALESCE(NULLIF(BTRIM(full_name),''), NULLIF(BTRIM(display_name),''), email, 'Utilizador de teste')
    INTO v_name FROM public.profiles WHERE id = v_uid;
  IF v_name IS NULL THEN RAISE EXCEPTION 'Perfil do utilizador não encontrado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=v_uid AND role::text='seller') THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (v_uid, 'seller');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seller_assignments WHERE user_id=v_uid AND lower(seller_name)=lower(v_name) AND category_id IS NULL) THEN
    INSERT INTO public.seller_assignments(user_id, seller_name, category_id) VALUES (v_uid, v_name, NULL);
  END IF;
  RETURN jsonb_build_object('ok',true,'seller_name',v_name,'user_id',v_uid);
END;
$$;
REVOKE ALL ON FUNCTION public.nexuspro_add_self_as_sip_test_seller() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nexuspro_add_self_as_sip_test_seller() TO authenticated;

-- A tomada da conversa é validada no servidor: só membros da fila podem assumir.
CREATE OR REPLACE FUNCTION public.claim_whatsapp_conversation(_conversation_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_conversation public.whatsapp_conversations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão inválida'; END IF;
  SELECT * INTO v_conversation FROM public.whatsapp_conversations
   WHERE id = _conversation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversa não encontrada'; END IF;
  IF v_conversation.assigned_to IS NOT NULL THEN RAISE EXCEPTION 'Esta conversa já foi assumida por outra pessoa'; END IF;
  IF v_conversation.assigned_team_id IS NOT NULL
     AND NOT public.app_is_admin(auth.uid())
     AND NOT EXISTS (
       SELECT 1 FROM public.whatsapp_team_members m
        WHERE m.team_id = v_conversation.assigned_team_id
          AND m.user_id = auth.uid() AND m.is_active
     ) THEN
    RAISE EXCEPTION 'Só os membros do sector atribuído podem assumir esta conversa';
  END IF;
  UPDATE public.whatsapp_conversations
     SET assigned_to = auth.uid(), bot_paused_until = NULL, handoff_status = 'accepted', updated_at = NOW()
   WHERE id = _conversation_id;
  RETURN _conversation_id;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_whatsapp_conversation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_conversation(UUID) TO authenticated;
