-- Agenda o disparo em massa a cada 5 min (a função já existia, mas nenhuma migration a agendava).
-- Não cria nada se já houver um agendamento dela, para nunca enviar em dobro.
-- Campanhas paradas em "Enviando" são pausadas antes, para não dispararem de surpresa.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende whatsapp-broadcast a cada 5 min por outro meio.';
  ELSIF EXISTS (SELECT 1 FROM cron.job WHERE command ILIKE '%whatsapp-broadcast%') THEN
    RAISE NOTICE 'whatsapp-broadcast já está agendado: nada a fazer.';
  ELSE
    UPDATE public.whatsapp_broadcasts SET status = 'paused', updated_at = NOW() WHERE status = 'running';
    PERFORM cron.schedule('whatsapp-broadcast-5min', '*/5 * * * *', $c$
      SELECT net.http_post(url := current_setting('app.settings.supabase_url', true) || '/functions/v1/whatsapp-broadcast',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb);
    $c$);
  END IF;
END $$;
