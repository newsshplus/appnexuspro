-- Schedule Google Feed sync every 6 hours
SELECT cron.unschedule('sync-google-feed-6h') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='sync-google-feed-6h');

SELECT cron.schedule(
  'sync-google-feed-6h',
  '0 */6 * * *',
  $$
  SELECT net.http_post(
    url:='https://xbrvrhfluzpslhnebbqv.supabase.co/functions/v1/fetch-google-feed',
    headers:='{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFhZGRhdGt4Z2xmdGxrcGVyY2l4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MTI4NTQsImV4cCI6MjA4ODk4ODg1NH0.A0ZNaGYDUU2IPsMFas7yF_Fydi_Uaz2OX-xznd5t5OQ"}'::jsonb,
    body:='{"cron":true}'::jsonb
  ) AS request_id;
  $$
);