ALTER TABLE public.meli_webhook_events ADD COLUMN IF NOT EXISTS notification_id text;
DROP INDEX IF EXISTS public.uq_meli_webhook_notification_id;
CREATE UNIQUE INDEX uq_meli_webhook_notification_id ON public.meli_webhook_events(notification_id);
CREATE INDEX IF NOT EXISTS idx_meli_webhook_events_user_topic ON public.meli_webhook_events(marketplace_user_id, topic, received_at DESC);
