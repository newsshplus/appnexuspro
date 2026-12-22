-- Atualiza os pedidos do Magento sozinho. Pode rodar mais de uma vez.
--  magento-pedidos-dia: a cada 2 horas, os pedidos mais recentes (até 150).
--  magento-pedidos-noite: de madrugada, revê a situação dos pedidos dos últimos 45 dias, 50 por vez.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'pg_cron ou pg_net não está instalado: nada foi agendado.';
    RETURN;
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('magento-pedidos-dia', 'magento-pedidos-noite');
  PERFORM cron.schedule('magento-pedidos-dia', '20 */2 * * *', $cmd$
    SELECT net.http_post(
      url := current_setting('app.settings.supabase_url', true) || '/functions/v1/magento-sync-orders',
      headers := json_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
      body := json_build_object('startDate', to_char(now() - interval '12 days', 'YYYY-MM-DD'), 'maxPages', 3)::jsonb
    );
  $cmd$);
  PERFORM cron.schedule('magento-pedidos-noite', '0-57/3 5 * * *', $cmd$
    SELECT net.http_post(
      url := current_setting('app.settings.supabase_url', true) || '/functions/v1/magento-sync-orders',
      headers := json_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
      body := json_build_object('startDate', to_char(now() - interval '45 days', 'YYYY-MM-DD'), 'maxPages', 1, 'currentPage', (extract(minute FROM now())::int / 3) + 1)::jsonb
    );
  $cmd$);
END $$;

SELECT jobname, schedule, active FROM cron.job WHERE jobname LIKE 'magento-%' ORDER BY jobname;
