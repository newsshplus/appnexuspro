-- ESCALONAMENTO WHATSAPP: setor -> próximo atendente -> bolsão; histórico de cards enviados.

-- BLOCO 1: colunas
ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS in_pool BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS escalation_tried UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE public.whatsapp_teams
  ADD COLUMN IF NOT EXISTS sla_minutes INTEGER NOT NULL DEFAULT 10;
CREATE INDEX IF NOT EXISTS whatsapp_conversations_pool_idx
  ON public.whatsapp_conversations(in_pool, handoff_status) WHERE in_pool;

CREATE TABLE IF NOT EXISTS public.whatsapp_card_sends (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'carousel',
  skus TEXT[] NOT NULL DEFAULT '{}',
  ok BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS whatsapp_card_sends_conv_idx ON public.whatsapp_card_sends(conversation_id, created_at DESC);
ALTER TABLE public.whatsapp_card_sends ENABLE ROW LEVEL SECURITY;

-- BLOCO 2: escolher atendente do setor (excluindo quem já tentou)
DROP FUNCTION IF EXISTS public.pick_whatsapp_team_member(UUID);
CREATE OR REPLACE FUNCTION public.pick_whatsapp_team_member(_team_id UUID, _exclude UUID[] DEFAULT '{}')
RETURNS UUID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT m.user_id
    FROM public.whatsapp_team_members m
   WHERE m.team_id = _team_id AND m.is_active
     AND NOT (m.user_id = ANY(COALESCE(_exclude, '{}')))
   ORDER BY (SELECT count(*) FROM public.whatsapp_conversations c
              WHERE c.assigned_to = m.user_id AND c.status = 'open'), m.priority, random()
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.pick_whatsapp_team_member(UUID, UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pick_whatsapp_team_member(UUID, UUID[]) TO service_role;

-- BLOCO 3: assumir conversa (bolsão liberado para qualquer pessoa com acesso à caixa, inclusive vendedores)
CREATE OR REPLACE FUNCTION public.claim_whatsapp_conversation(_conversation_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_c public.whatsapp_conversations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão inválida'; END IF;
  SELECT * INTO v_c FROM public.whatsapp_conversations WHERE id = _conversation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversa não encontrada'; END IF;
  IF v_c.assigned_to IS NOT NULL THEN RAISE EXCEPTION 'Esta conversa já foi assumida por outra pessoa'; END IF;
  IF v_c.in_pool THEN
    IF NOT public.app_is_admin(auth.uid()) AND NOT public.app_can_read_inbox(auth.uid(), v_c.inbox_id) THEN
      RAISE EXCEPTION 'Sem permissão para atender esta caixa';
    END IF;
  ELSIF v_c.assigned_team_id IS NOT NULL
     AND NOT public.app_is_admin(auth.uid())
     AND NOT EXISTS (SELECT 1 FROM public.whatsapp_team_members m
                      WHERE m.team_id = v_c.assigned_team_id AND m.user_id = auth.uid() AND m.is_active) THEN
    RAISE EXCEPTION 'Só os membros do sector atribuído podem assumir esta conversa';
  END IF;
  UPDATE public.whatsapp_conversations
     SET assigned_to = auth.uid(), assigned_at = NOW(), in_pool = FALSE, bot_paused_until = NULL,
         handoff_status = 'accepted', updated_at = NOW()
   WHERE id = _conversation_id;
  RETURN _conversation_id;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_whatsapp_conversation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_conversation(UUID) TO authenticated;

-- BLOCO 4: escalonamento por prazo (setor -> próximo do setor -> bolsão)
-- A versão atual desta rotina está em docs/REPASSE_POR_DEMORA.sql: rode aquele arquivo depois deste.
CREATE OR REPLACE FUNCTION public.whatsapp_escalate_overdue()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; v_tried UUID[]; v_next UUID; v_n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT c.id, c.assigned_to, c.assigned_team_id, c.escalation_tried,
           COALESCE(c.assigned_at, c.handoff_requested_at) AS since
      FROM public.whatsapp_conversations c
      LEFT JOIN public.whatsapp_teams t ON t.id = c.assigned_team_id
     WHERE c.status = 'open' AND NOT c.in_pool
       AND c.handoff_status IN ('pending', 'accepted')
       AND c.handoff_requested_at IS NOT NULL
       AND COALESCE(c.assigned_at, c.handoff_requested_at) < NOW() - make_interval(mins => COALESCE(t.sla_minutes, 10))
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m
                        WHERE m.conversation_id = c.id AND m.direction = 'out' AND m.sent_by IS NOT NULL
                          AND m.created_at > COALESCE(c.assigned_at, c.handoff_requested_at))
     FOR UPDATE OF c SKIP LOCKED
  LOOP
    v_tried := COALESCE(r.escalation_tried, '{}');
    IF r.assigned_to IS NOT NULL THEN v_tried := array_append(v_tried, r.assigned_to); END IF;
    v_next := NULL;
    IF r.assigned_team_id IS NOT NULL THEN
      v_next := public.pick_whatsapp_team_member(r.assigned_team_id, v_tried);
    END IF;
    IF v_next IS NOT NULL THEN
      UPDATE public.whatsapp_conversations
         SET assigned_to = v_next, assigned_at = NOW(), escalation_tried = v_tried, handoff_status = 'accepted'
       WHERE id = r.id;
    ELSE
      UPDATE public.whatsapp_conversations
         SET assigned_to = NULL, assigned_at = NOW(), in_pool = TRUE, escalation_tried = v_tried, handoff_status = 'pending'
       WHERE id = r.id;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_escalate_overdue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_escalate_overdue() TO service_role;

-- BLOCO 5: agendar a cada minuto (precisa de pg_cron)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'whatsapp-escalate-overdue';
    PERFORM cron.schedule('whatsapp-escalate-overdue', '* * * * *', 'SELECT public.whatsapp_escalate_overdue();');
  END IF;
END $$;
