-- FOLLOW-UP AUTOMÁTICO DE WHATSAPP — rode no SQL Editor do Supabase (sbnexuspro). Vem DESLIGADO: nada é enviado até você ativar por caixa.
CREATE TABLE IF NOT EXISTS public.whatsapp_followup_rules (
  inbox_id UUID PRIMARY KEY REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  -- [{ "delay_hours": 24, "message": "Olá {nome}, ..." }, ...]  (tempo desde a última mensagem enviada)
  steps JSONB NOT NULL DEFAULT '[{"delay_hours":24,"message":"Olá {nome}! Passando para saber se ainda posso ajudar com a sua compra."},{"delay_hours":72,"message":"Olá {nome}, ainda tem interesse? Posso preparar uma condição especial para você."},{"delay_hours":168,"message":"Olá {nome}, vou encerrar seu atendimento por aqui. Se precisar, é só chamar!"}]'::jsonb,
  start_hour INT NOT NULL DEFAULT 9 CHECK (start_hour BETWEEN 0 AND 23),
  end_hour INT NOT NULL DEFAULT 18 CHECK (end_hour BETWEEN 1 AND 24),
  max_per_run INT NOT NULL DEFAULT 20 CHECK (max_per_run BETWEEN 1 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.whatsapp_followup_state (
  conversation_id UUID PRIMARY KEY REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  step_done INT NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ,
  stopped BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.whatsapp_followup_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_followup_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS followup_rules_admin ON public.whatsapp_followup_rules;
CREATE POLICY followup_rules_admin ON public.whatsapp_followup_rules FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')));

DROP POLICY IF EXISTS followup_state_read ON public.whatsapp_followup_state;
CREATE POLICY followup_state_read ON public.whatsapp_followup_state FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente')));

-- Agendamento a cada 15 min (só se pg_cron/pg_net existirem). Ajuste a URL/Chave se o seu projeto usar outro padrão.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('whatsapp-followup-15min', '*/15 * * * *', $c$
      SELECT net.http_post(
        url := current_setting('app.settings.supabase_url', true) || '/functions/v1/whatsapp-followup',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb);
    $c$);
  ELSE
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende a função whatsapp-followup a cada 15 min por outro meio.';
  END IF;
END $$;
