-- Agenda o aviso de pedido (a cada 10 min) e o lembrete de carrinho do site (a cada 30 min).
-- Nada é enviado enquanto as opções não forem ligadas na tela. Pode rodar mais de uma vez.
DO $$
DECLARE
  j record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'pg_cron ou pg_net não está instalado: nada foi agendado.';
    RETURN;
  END IF;
  FOR j IN SELECT * FROM (VALUES
    ('order-status-watch', '*/10 * * * *'),
    ('cart-recovery-whatsapp', '7,37 * * * *')
  ) AS t(fn, quando) LOOP
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = j.fn;
    PERFORM cron.schedule(j.fn, j.quando, format($cmd$
      SELECT net.http_post(
        url := current_setting('app.settings.supabase_url', true) || '/functions/v1/%s',
        headers := json_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{}'::jsonb
      );
    $cmd$, j.fn));
  END LOOP;
END $$;

SELECT jobname, schedule, active FROM cron.job WHERE jobname IN ('order-status-watch', 'cart-recovery-whatsapp');
