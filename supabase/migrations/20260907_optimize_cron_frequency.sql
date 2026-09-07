-- Otimização da Frequência de Cron Jobs e Tráfego (Egress / Supabase)
-- Reduz a frequência de jobs que puxam dados externos pesados e otimiza payload

-- 1. Ajustar system-auto-sync de 1 hora para 3 horas (ou desativar execuções desnecessárias)
-- O cooldown padrão já foi ajustado para 3 horas no código (THREE_HOURS_MS = 3 * 60 * 60 * 1000),
-- mas garantimos que o agendamento no pg_cron reflita isso para evitar chamadas vazias.

DO $$
BEGIN
  -- Tenta atualizar o cron job se existir no pg_cron
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    -- Remove agendamentos excessivos antigos se houverem
    PERFORM cron.unschedule('system-auto-sync-hourly');
    PERFORM cron.unschedule('sync-google-feed-6h');

    -- Recria com frequências mais inteligentes e econômicas (Egress savings)
    -- system-auto-sync agora a cada 4 horas
    PERFORM cron.schedule(
      'system-auto-sync-optimized',
      '0 */4 * * *',
      $$
      SELECT
        net.http_post(
          url := current_setting('app.settings.supabase_url', true) || '/functions/v1/system-auto-sync',
          headers := json_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true)
          )::jsonb,
          body := '{"source": "cron-optimized"}'::jsonb
        ) AS request_id;
      $$
    );

    -- Google Feed sincronizado 1x ao dia (ao invés de a cada 6h)
    PERFORM cron.schedule(
      'sync-google-feed-daily',
      '0 3 * * *',
      $$
      SELECT
        net.http_post(
          url := current_setting('app.settings.supabase_url', true) || '/functions/v1/fetch-google-feed',
          headers := json_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true)
          )::jsonb,
          body := '{"cron": true, "source": "cron-optimized"}'::jsonb
        ) AS request_id;
      $$
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron schedule notice: %', SQLERRM;
END $$;
