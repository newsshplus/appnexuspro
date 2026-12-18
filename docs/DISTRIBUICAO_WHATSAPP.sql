-- DISTRIBUIÇÃO AUTOMÁTICA DE CONVERSAS — rode no SQL Editor do Supabase (sbnexuspro).
-- Cada setor (whatsapp_teams) passa a ter um modo: 'queue' (padrão: fila, quem quiser assume) ou 'round_robin' (o sistema atribui ao membro com menos conversas abertas).
ALTER TABLE public.whatsapp_teams
  ADD COLUMN IF NOT EXISTS distribution_mode TEXT NOT NULL DEFAULT 'queue' CHECK (distribution_mode IN ('queue','round_robin'));

CREATE OR REPLACE FUNCTION public.pick_whatsapp_team_member(_team_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.user_id
  FROM public.whatsapp_team_members m
  JOIN public.whatsapp_teams t ON t.id = m.team_id AND t.is_active AND t.distribution_mode = 'round_robin'
  WHERE m.team_id = _team_id AND m.is_active
  ORDER BY
    (SELECT count(*) FROM public.whatsapp_conversations c
      WHERE c.assigned_to = m.user_id AND c.status = 'open' AND c.handoff_status IN ('pending','accepted')) ASC,
    m.priority ASC,
    random()
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.pick_whatsapp_team_member(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pick_whatsapp_team_member(UUID) TO service_role;
