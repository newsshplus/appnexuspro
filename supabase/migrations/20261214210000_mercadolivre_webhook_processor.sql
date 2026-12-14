-- Durable Mercado Livre webhook processing queue and isolated resource mirror.
ALTER TABLE public.meli_webhook_events
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS processing_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_meli_webhook_events_ready
  ON public.meli_webhook_events(COALESCE(next_attempt_at, received_at), received_at)
  WHERE processed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.meli_resource_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_user_id text NOT NULL,
  topic text NOT NULL,
  resource text NOT NULL,
  response jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (marketplace_user_id, topic, resource)
);
ALTER TABLE public.meli_resource_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meli_resource_snapshots FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.claim_meli_webhook_events(p_limit integer DEFAULT 20)
RETURNS SETOF public.meli_webhook_events
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidates AS (
    SELECT id
    FROM public.meli_webhook_events
    WHERE processed_at IS NULL
      AND attempts < 8
      AND COALESCE(next_attempt_at, received_at) <= now()
      AND (processing_started_at IS NULL OR processing_started_at < now() - interval '10 minutes')
    ORDER BY received_at
    FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50)
  )
  UPDATE public.meli_webhook_events e
  SET attempts = e.attempts + 1,
      last_attempt_at = now(),
      processing_started_at = now(),
      processing_error = NULL
  FROM candidates c
  WHERE e.id = c.id
  RETURNING e.*;
$$;
REVOKE ALL ON FUNCTION public.claim_meli_webhook_events(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_meli_webhook_events(integer) TO service_role;
