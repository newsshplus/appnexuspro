-- Enable pg_cron if not already enabled
create extension if not exists pg_cron;

-- Schedule the model sync daily at 00:00 UTC
select cron.schedule(
  'daily-ai-model-sync',
  '0 0 * * *',
  $$
  select
    net.http_post(
      url := 'https://xbrvrhfluzpslhnebbqv.supabase.co/functions/v1/sync-ai-models',
      headers := '{"Content-Type": "application/json", "Authorization": "Bearer ' || current_setting('app.settings.service_role_key') || '"}'::jsonb
    ) as request_id;
  $$
);
