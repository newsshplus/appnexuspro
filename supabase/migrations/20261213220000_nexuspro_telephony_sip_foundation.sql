-- NexusPro 2027 · Etapa 5/8
-- Fundação SIP independente de fornecedor. Tudo fica desactivado por defeito.
-- Não cria chamadas, não publica credenciais e não activa um fornecedor.
-- Segredos são guardados exclusivamente como ciphertext, gerido pelo backend.

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_providers (
  provider_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  integration_status TEXT NOT NULL DEFAULT 'catalogued'
    CHECK (integration_status IN ('catalogued', 'validating', 'validated', 'disabled')),
  supports_sip_wss BOOLEAN NOT NULL DEFAULT FALSE,
  supports_ephemeral_credentials BOOLEAN NOT NULL DEFAULT FALSE,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  public_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT is_enabled OR (
    integration_status = 'validated'
    AND supports_sip_wss
    AND supports_ephemeral_credentials
  ))
);

INSERT INTO public.nexuspro_telephony_providers(provider_key, display_name)
VALUES
  ('custom_sip', 'SIP próprio / Asterisk / FreePBX'),
  ('linha_virtual', 'Linha Virtual PABX'),
  ('telnyx', 'Telnyx'),
  ('twilio', 'Twilio'),
  ('vonage', 'Vonage'),
  ('plivo', 'Plivo'),
  ('zenvia', 'Zenvia'),
  ('meo_altice', 'MEO / Altice'),
  ('vodafone', 'Vodafone'),
  ('nos', 'NOS')
ON CONFLICT (provider_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_sip_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key TEXT NOT NULL REFERENCES public.nexuspro_telephony_providers(provider_key) ON UPDATE CASCADE,
  assigned_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  account_label TEXT NOT NULL,
  extension TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'disabled'
    CHECK (status IN ('draft', 'disabled', 'ready', 'error')),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  can_receive_calls BOOLEAN NOT NULL DEFAULT FALSE,
  can_transfer BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT is_enabled OR status = 'ready')
);

CREATE INDEX IF NOT EXISTS nexuspro_telephony_sip_accounts_owner_idx
  ON public.nexuspro_telephony_sip_accounts(assigned_user_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS nexuspro_telephony_sip_accounts_provider_extension_uq
  ON public.nexuspro_telephony_sip_accounts(provider_key, extension);

-- O payload contém username, domínio, WSS, password e parâmetros específicos,
-- sempre cifrados no backend com AES-256-GCM. Nunca conceder SELECT ao browser.
CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_sip_credentials (
  account_id UUID PRIMARY KEY REFERENCES public.nexuspro_telephony_sip_accounts(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL,
  nonce TEXT NOT NULL,
  key_version TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_call_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.nexuspro_telephony_sip_accounts(id) ON DELETE RESTRICT,
  assigned_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  provider_call_id TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound', 'internal')),
  remote_party TEXT,
  status TEXT NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'ringing', 'answered', 'completed', 'missed', 'failed', 'cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS nexuspro_telephony_provider_call_id_uq
  ON public.nexuspro_telephony_call_sessions(provider_call_id)
  WHERE provider_call_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS nexuspro_telephony_call_sessions_owner_time_idx
  ON public.nexuspro_telephony_call_sessions(assigned_user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  account_id UUID REFERENCES public.nexuspro_telephony_sip_accounts(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS nexuspro_telephony_audit_events_time_idx
  ON public.nexuspro_telephony_audit_events(created_at DESC);

-- Limite rígido: no máximo duas contas SIP não desactivadas por vendedor.
CREATE OR REPLACE FUNCTION public.nexuspro_telephony_enforce_seller_account_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $nexus_fn$
DECLARE
  v_count INTEGER;
  v_is_seller BOOLEAN;
  v_provider_enabled BOOLEAN;
BEGIN
  IF NEW.status = 'disabled' THEN
    RETURN NEW;
  END IF;

  IF NEW.is_enabled THEN
    SELECT is_enabled INTO v_provider_enabled
    FROM public.nexuspro_telephony_providers
    WHERE provider_key = NEW.provider_key;

    IF NOT COALESCE(v_provider_enabled, FALSE) THEN
      RAISE EXCEPTION 'O fornecedor SIP ainda não foi validado e activado';
    END IF;
  END IF;

  IF NEW.assigned_user_id IS NULL THEN
    RAISE EXCEPTION 'A conta SIP precisa de um vendedor associado';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.assigned_user_id::text, 0));

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles r
    JOIN public.seller_assignments sa ON sa.user_id = r.user_id
    WHERE r.user_id = NEW.assigned_user_id
      AND r.role::text = 'seller'
  ) INTO v_is_seller;

  IF NOT v_is_seller THEN
    RAISE EXCEPTION 'Só vendedores activos podem ter contas SIP atribuídas';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.nexuspro_telephony_sip_accounts a
  WHERE a.assigned_user_id = NEW.assigned_user_id
    AND a.id IS DISTINCT FROM NEW.id
    AND a.status <> 'disabled';

  IF v_count >= 2 THEN
    RAISE EXCEPTION 'Cada vendedor pode ter no máximo duas contas SIP activas';
  END IF;

  RETURN NEW;
END;
$nexus_fn$;

REVOKE ALL ON FUNCTION public.nexuspro_telephony_enforce_seller_account_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS nexuspro_telephony_sip_account_limit ON public.nexuspro_telephony_sip_accounts;
CREATE TRIGGER nexuspro_telephony_sip_account_limit
  BEFORE INSERT OR UPDATE OF assigned_user_id, status, is_enabled
  ON public.nexuspro_telephony_sip_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.nexuspro_telephony_enforce_seller_account_limit();

-- Só permite transferências para um ramal activo, pronto e explicitamente autorizado.
CREATE OR REPLACE FUNCTION public.nexuspro_telephony_authorize_transfer(_target_extension TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $nexus_fn$
DECLARE
  v_actor UUID := auth.uid();
  v_has_source BOOLEAN;
  v_target_allowed BOOLEAN;
  v_source_provider TEXT;
  v_target_provider TEXT;
BEGIN
  IF v_actor IS NULL OR NULLIF(BTRIM(_target_extension), '') IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT a.provider_key INTO v_source_provider
  FROM public.nexuspro_telephony_sip_accounts a
  JOIN public.user_roles r ON r.user_id = a.assigned_user_id AND r.role::text = 'seller'
  JOIN public.seller_assignments sa ON sa.user_id = a.assigned_user_id
  JOIN public.nexuspro_telephony_providers p ON p.provider_key = a.provider_key
  WHERE a.assigned_user_id = v_actor
    AND a.is_enabled = TRUE
    AND a.status = 'ready'
    AND p.is_enabled = TRUE
  ORDER BY a.created_at
  LIMIT 1;
  v_has_source := v_source_provider IS NOT NULL;

  SELECT a.provider_key INTO v_target_provider
  FROM public.nexuspro_telephony_sip_accounts a
  JOIN public.nexuspro_telephony_providers p ON p.provider_key = a.provider_key
  WHERE a.extension = BTRIM(_target_extension)
    AND a.is_enabled = TRUE
    AND a.status = 'ready'
    AND a.can_receive_calls = TRUE
    AND a.can_transfer = TRUE
    AND p.is_enabled = TRUE
  LIMIT 1;
  v_target_allowed := v_target_provider IS NOT NULL;

  -- Transferência directa só é garantida dentro do mesmo PBX/fornecedor.
  RETURN v_has_source AND v_target_allowed AND v_source_provider = v_target_provider;
END;
$nexus_fn$;

REVOKE ALL ON FUNCTION public.nexuspro_telephony_authorize_transfer(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nexuspro_telephony_authorize_transfer(TEXT) TO authenticated;

ALTER TABLE public.nexuspro_telephony_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexuspro_telephony_sip_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexuspro_telephony_sip_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexuspro_telephony_call_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexuspro_telephony_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS nexuspro_telephony_providers_read ON public.nexuspro_telephony_providers;
CREATE POLICY nexuspro_telephony_providers_read
  ON public.nexuspro_telephony_providers
  FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS nexuspro_telephony_providers_admin ON public.nexuspro_telephony_providers;
CREATE POLICY nexuspro_telephony_providers_admin
  ON public.nexuspro_telephony_providers
  FOR ALL TO authenticated
  USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS nexuspro_telephony_accounts_read ON public.nexuspro_telephony_sip_accounts;
CREATE POLICY nexuspro_telephony_accounts_read
  ON public.nexuspro_telephony_sip_accounts
  FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid() OR public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS nexuspro_telephony_accounts_admin ON public.nexuspro_telephony_sip_accounts;
CREATE POLICY nexuspro_telephony_accounts_admin
  ON public.nexuspro_telephony_sip_accounts
  FOR ALL TO authenticated
  USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS nexuspro_telephony_calls_read ON public.nexuspro_telephony_call_sessions;
CREATE POLICY nexuspro_telephony_calls_read
  ON public.nexuspro_telephony_call_sessions
  FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid() OR public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS nexuspro_telephony_audit_admin ON public.nexuspro_telephony_audit_events;
CREATE POLICY nexuspro_telephony_audit_admin
  ON public.nexuspro_telephony_audit_events
  FOR SELECT TO authenticated
  USING (public.app_is_admin(auth.uid()));

GRANT ALL ON public.nexuspro_telephony_providers, public.nexuspro_telephony_sip_accounts, public.nexuspro_telephony_sip_credentials, public.nexuspro_telephony_call_sessions, public.nexuspro_telephony_audit_events TO service_role;

GRANT SELECT ON public.nexuspro_telephony_providers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nexuspro_telephony_sip_accounts TO authenticated;
GRANT SELECT ON public.nexuspro_telephony_call_sessions TO authenticated;
GRANT SELECT ON public.nexuspro_telephony_audit_events TO authenticated;

REVOKE ALL ON public.nexuspro_telephony_sip_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.nexuspro_telephony_sip_credentials TO service_role;
REVOKE INSERT, UPDATE, DELETE ON public.nexuspro_telephony_call_sessions FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.nexuspro_telephony_audit_events FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.nexuspro_telephony_sip_credentials IS
  'Segredos SIP cifrados no backend. Sem leitura pelo browser, incluindo administradores.';
COMMENT ON TABLE public.nexuspro_telephony_call_sessions IS
  'Metadados de chamadas humanas. Gravações e resumos pertencem à etapa 6 e não são guardados aqui.';
COMMENT ON TABLE public.nexuspro_telephony_providers IS
  'Catálogo de fornecedores. Nenhum fornecedor é activado sem validação de SIP WSS e credenciais temporárias.';
