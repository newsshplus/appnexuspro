-- Durable, idempotent inbox for Mercado Livre notifications.
ALTER TABLE public.meli_webhook_events
  ADD COLUMN IF NOT EXISTS notification_id text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_meli_webhook_notification_id
  ON public.meli_webhook_events(notification_id)
  WHERE notification_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_meli_webhook_events_user_topic
  ON public.meli_webhook_events(marketplace_user_id, topic, received_at DESC);
