-- Mercado Livre seller connection foundation. Credentials are encrypted by the Edge Function.
CREATE TABLE IF NOT EXISTS public.meli_seller_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_user_id text NOT NULL UNIQUE,
  nickname text,
  country_id text,
  scopes text[] NOT NULL DEFAULT '{}',
  access_token_ciphertext text NOT NULL,
  refresh_token_ciphertext text NOT NULL,
  token_expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','reauthorization_required','disconnected')),
  connected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_validated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.meli_seller_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meli_seller_accounts FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.meli_oauth_states (
  state_hash text PRIMARY KEY,
  initiated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.meli_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meli_oauth_states FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.meli_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_user_id text,
  topic text NOT NULL,
  resource text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_error text,
  UNIQUE(topic, resource, marketplace_user_id)
);
ALTER TABLE public.meli_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meli_webhook_events FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_meli_webhook_events_pending
  ON public.meli_webhook_events(received_at) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_meli_seller_accounts_status
  ON public.meli_seller_accounts(status, token_expires_at);
