
-- Reschedule system-auto-sync to run every hour (syncAll + force) so o sistema
-- atualiza sozinho mesmo sem ninguém logado.
DO $$
DECLARE
  jid bigint;
BEGIN
  FOR jid IN SELECT jobid FROM cron.job WHERE jobname IN ('system-auto-sync-3h', 'system-auto-sync-hourly')
  LOOP
    PERFORM cron.unschedule(jid);
  END LOOP;
END $$;

SELECT cron.schedule(
  'system-auto-sync-hourly',
  '0 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://xbrvrhfluzpslhnebbqv.supabase.co/functions/v1/system-auto-sync',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFhZGRhdGt4Z2xmdGxrcGVyY2l4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MTI4NTQsImV4cCI6MjA4ODk4ODg1NH0.A0ZNaGYDUU2IPsMFas7yF_Fydi_Uaz2OX-xznd5t5OQ","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFhZGRhdGt4Z2xmdGxrcGVyY2l4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MTI4NTQsImV4cCI6MjA4ODk4ODg1NH0.A0ZNaGYDUU2IPsMFas7yF_Fydi_Uaz2OX-xznd5t5OQ"}'::jsonb,
    body := '{"source":"cron","syncAll":true,"force":true}'::jsonb
  ) AS request_id;
  $$
);
