-- Registro de leads perdidos por demora (para o relatório por vendedor) + agenda do resumo diário e da varredura de chamadas perdidas.
CREATE TABLE IF NOT EXISTS public.whatsapp_escalation_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  from_user_id UUID NOT NULL,
  to_user_id UUID,
  to_pool BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS whatsapp_escalation_log_time_idx ON public.whatsapp_escalation_log(created_at, from_user_id);
ALTER TABLE public.whatsapp_escalation_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_escalation_log FROM anon;
DROP POLICY IF EXISTS escalation_log_admin_read ON public.whatsapp_escalation_log;
CREATE POLICY escalation_log_admin_read ON public.whatsapp_escalation_log FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')));

CREATE OR REPLACE FUNCTION public.whatsapp_escalate_overdue()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD; v_tried UUID[]; v_next UUID; v_n INTEGER := 0;
  v_away UUID[] := '{}'; v_json JSONB; v_local TIMESTAMP := NOW() AT TIME ZONE 'America/Sao_Paulo';
  v_open BOOLEAN; v_row_open BOOLEAN;
  v_hol BOOLEAN := FALSE; v_after BOOLEAN := FALSE; v_floor TIMESTAMPTZ := '-infinity'; v_opens TIME := '09:00';
  y INT := EXTRACT(YEAR FROM v_local)::int; a0 INT; b0 INT; c0 INT; h0 INT; l0 INT; m0 INT; v_good_friday DATE;
BEGIN
  -- Ausentes hoje, marcados em Férias e sorteio. Se não der para ler, ninguém é tratado como ausente.
  BEGIN
    SELECT s.value::text::jsonb INTO v_json FROM public.system_settings s WHERE s.key = 'sales_rotation' LIMIT 1;
    IF jsonb_typeof(v_json) = 'string' THEN v_json := (v_json #>> '{}')::jsonb; END IF;
    IF jsonb_typeof(v_json -> 'away') = 'object' THEN
      SELECT COALESCE(array_agg(a.key::uuid), '{}') INTO v_away
        FROM jsonb_each(v_json -> 'away') a
       WHERE to_char(v_local, 'YYYY-MM-DD') BETWEEN a.value ->> 'from' AND a.value ->> 'to';
    END IF;
  EXCEPTION WHEN OTHERS THEN v_away := '{}';
  END;
  -- O sorteio só vale no horário de atendimento; fora dele a conversa espera no bolsão, como antes.
  v_open := EXTRACT(ISODOW FROM v_local) <= 5 AND v_local::time >= '09:00' AND v_local::time < '18:00';
  BEGIN
    SELECT h.is_open AND v_local::time >= h.opens_at AND v_local::time < h.closes_at INTO v_row_open
      FROM public.crm_business_hours h WHERE h.weekday = EXTRACT(ISODOW FROM v_local)::int LIMIT 1;
    v_open := COALESCE(v_row_open, v_open);
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  -- Feriados nacionais: datas fixas e Sexta-feira Santa (dois dias antes da Páscoa).
  a0 := y % 19; b0 := y / 100; c0 := y % 100;
  h0 := (19 * a0 + b0 - b0 / 4 - (b0 - (b0 + 8) / 25 + 1) / 3 + 15) % 30;
  l0 := (32 + 2 * (b0 % 4) + 2 * (c0 / 4) - h0 - (c0 % 4)) % 7;
  m0 := (a0 + 11 * h0 + 22 * l0) / 451;
  v_good_friday := make_date(y, (h0 + l0 - 7 * m0 + 114) / 31, (h0 + l0 - 7 * m0 + 114) % 31 + 1) - 2;
  v_hol := to_char(v_local, 'MM-DD') IN ('01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25') OR v_local::date = v_good_friday;
  v_after := to_char(v_local - INTERVAL '1 day', 'MM-DD') IN ('01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25') OR v_local::date - 1 = v_good_friday;
  IF v_hol THEN v_open := FALSE; END IF;
  -- No dia seguinte ao feriado, o prazo conta a partir da abertura.
  IF v_after THEN
    BEGIN
      SELECT COALESCE(h.opens_at, v_opens) INTO v_opens FROM public.crm_business_hours h WHERE h.weekday = EXTRACT(ISODOW FROM v_local)::int LIMIT 1;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    v_floor := (v_local::date + COALESCE(v_opens, '09:00'::time)) AT TIME ZONE 'America/Sao_Paulo';
  END IF;

  FOR r IN
    SELECT c.id, c.inbox_id, c.assigned_to, c.assigned_team_id, c.escalation_tried
      FROM public.whatsapp_conversations c
      LEFT JOIN public.whatsapp_teams t ON t.id = c.assigned_team_id
     WHERE c.status = 'open' AND NOT c.in_pool
       AND c.handoff_status IN ('pending', 'accepted')
       AND c.handoff_requested_at IS NOT NULL
       -- Feriado: quem já tem vendedor fica com ele; sem ninguém, segue para o bolsão como sempre.
       AND (c.assigned_to IS NULL OR (NOT v_hol AND v_floor < NOW() - make_interval(mins => COALESCE(t.sla_minutes, 10))))
       AND COALESCE(c.assigned_at, c.handoff_requested_at) < NOW() - make_interval(mins => COALESCE(t.sla_minutes, 10))
       AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages m
                        WHERE m.conversation_id = c.id AND m.direction = 'out' AND m.sent_by IS NOT NULL
                          AND m.created_at > COALESCE(c.assigned_at, c.handoff_requested_at))
     FOR UPDATE OF c SKIP LOCKED
  LOOP
    v_tried := COALESCE(r.escalation_tried, '{}');
    IF r.assigned_to IS NOT NULL AND NOT (r.assigned_to = ANY(v_tried)) THEN v_tried := array_append(v_tried, r.assigned_to); END IF;
    v_next := NULL;
    IF r.assigned_team_id IS NOT NULL THEN
      v_next := public.pick_whatsapp_team_member(r.assigned_team_id, v_tried || v_away);
    END IF;
    -- Sem setor, ou setor sem mais ninguém: sorteia vendedor com acesso à caixa, até 3 pessoas ao todo. Depois, bolsão.
    IF v_next IS NULL AND v_open AND cardinality(v_tried) < 3 THEN
      BEGIN
        SELECT u.user_id INTO v_next
          FROM public.user_roles u
         WHERE u.role::text = 'user'
           AND NOT (u.user_id = ANY(v_tried || v_away))
           AND EXISTS (SELECT 1 FROM public.seller_assignments s WHERE s.user_id::text = u.user_id::text AND btrim(COALESCE(s.seller_name, '')) <> '')
           AND EXISTS (SELECT 1 FROM public.whatsapp_inbox_permissions p WHERE p.user_id = u.user_id AND p.inbox_id = r.inbox_id AND COALESCE(p.can_send, TRUE))
         ORDER BY random() LIMIT 1;
      EXCEPTION WHEN OTHERS THEN v_next := NULL;
      END;
    END IF;
    IF r.assigned_to IS NOT NULL THEN
      INSERT INTO public.whatsapp_escalation_log(conversation_id, from_user_id, to_user_id, to_pool)
      VALUES (r.id, r.assigned_to, v_next, v_next IS NULL);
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

-- Agenda (precisa de pg_cron + pg_net): resumo diário 8h de Brasília (11:00 UTC, seg-sáb) e varredura de chamadas perdidas a cada 5 min.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('daily-digest-8h', '0 11 * * 1-6', $c$
      SELECT net.http_post(url := current_setting('app.settings.supabase_url', true) || '/functions/v1/daily-digest',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{"action":"send"}'::jsonb);
    $c$);
    PERFORM cron.schedule('telephony-missed-sweep-5min', '*/5 * * * *', $c$
      SELECT net.http_post(url := current_setting('app.settings.supabase_url', true) || '/functions/v1/telephony-missed-sweep',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb);
    $c$);
  ELSE
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende daily-digest (08h) e telephony-missed-sweep (5 min) por outro meio.';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
