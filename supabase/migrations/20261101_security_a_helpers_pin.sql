-- ============================================================================
-- FASE 1 / SEGURANÇA — Parte A: funções auxiliares de papel e PIN do admin no servidor
-- Idempotente. Não depende de has_role.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Papéis ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_has_role(_uid UUID, _role TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = _role);
$$;

CREATE OR REPLACE FUNCTION public.app_is_admin(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_has_role(_uid, 'admin');
$$;

-- Quem pode gravar dados importados: admin, financeiro ou usuário com a permissão "can_upload".
CREATE OR REPLACE FUNCTION public.app_can_upload(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_has_role(_uid, 'admin')
      OR public.app_has_role(_uid, 'financeiro')
      OR EXISTS (SELECT 1 FROM public.user_menu_permissions
                  WHERE user_id = _uid AND menu_key = 'can_upload' AND allowed IS TRUE);
$$;

-- Auditoria de pedidos (cancelamentos, pedidos do site com vendedor): admin ou usuário com a permissão "can_audit_orders".
CREATE OR REPLACE FUNCTION public.app_can_audit(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = 'admin')
      OR EXISTS (SELECT 1 FROM public.user_menu_permissions WHERE user_id = _uid AND menu_key = 'can_audit_orders' AND allowed IS TRUE);
$$;
GRANT EXECUTE ON FUNCTION public.app_can_audit(UUID) TO authenticated, service_role;

-- Configurações que são segredos: só admin lê/escreve (ver Parte C).
CREATE OR REPLACE FUNCTION public.app_is_sensitive_setting(_key TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT _key ~* '(api_key|apikey|password|secret|consumer_key|private_key|openrouter_key|ninerouter_key|_token$|^pdv_admin_pin$|_pin$|^magento_username$)';
$$;

GRANT EXECUTE ON FUNCTION public.app_has_role(UUID, TEXT)        TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_is_admin(UUID)              TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_can_upload(UUID)            TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_is_sensitive_setting(TEXT)  TO authenticated, service_role;
-- Compatibilidade com a função criada antes (usada em políticas já aplicadas).
CREATE OR REPLACE FUNCTION public.pdv_is_admin(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_is_admin(_uid);
$$;
GRANT EXECUTE ON FUNCTION public.pdv_is_admin(UUID) TO authenticated, service_role;

-- PIN do administrador (hash bcrypt; nunca chega ao navegador) ---------------------
CREATE TABLE IF NOT EXISTS public.pdv_admin_pin (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  pin_hash TEXT NOT NULL,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pdv_pin_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pdv_pin_attempts_user ON public.pdv_pin_attempts(user_id, created_at DESC);

-- Token temporário de liberação (60 min) emitido quando o PIN confere.
CREATE TABLE IF NOT EXISTS public.pdv_release_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by UUID NOT NULL,
  context JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pdv_release_tokens_user ON public.pdv_release_tokens(requested_by, expires_at DESC);

ALTER TABLE public.pdv_admin_pin     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pdv_pin_attempts  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pdv_release_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pdv_admin_pin, public.pdv_pin_attempts, public.pdv_release_tokens FROM anon, authenticated;

-- Auditoria: admin lê tentativas e tokens (o hash do PIN nunca é exposto).
DROP POLICY IF EXISTS "pin_attempts_admin_read" ON public.pdv_pin_attempts;
CREATE POLICY "pin_attempts_admin_read" ON public.pdv_pin_attempts FOR SELECT TO authenticated USING (public.app_is_admin(auth.uid()));
DROP POLICY IF EXISTS "release_tokens_admin_read" ON public.pdv_release_tokens;
CREATE POLICY "release_tokens_admin_read" ON public.pdv_release_tokens FOR SELECT TO authenticated USING (public.app_is_admin(auth.uid()));
GRANT SELECT ON public.pdv_pin_attempts, public.pdv_release_tokens TO authenticated;

-- Admin define/troca o PIN (mínimo 6 caracteres). Trocar o PIN invalida tokens vigentes.
CREATE OR REPLACE FUNCTION public.set_pdv_admin_pin(_pin TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem definir o PIN';
  END IF;
  IF _pin IS NULL OR length(_pin) < 6 THEN
    RAISE EXCEPTION 'O PIN precisa ter pelo menos 6 caracteres';
  END IF;
  INSERT INTO public.pdv_admin_pin (id, pin_hash, updated_by, updated_at)
  VALUES (1, extensions.crypt(_pin, extensions.gen_salt('bf', 10)), auth.uid(), now())
  ON CONFLICT (id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, updated_by = EXCLUDED.updated_by, updated_at = now();
  UPDATE public.pdv_release_tokens SET revoked_at = now() WHERE revoked_at IS NULL AND expires_at > now();
END $$;
REVOKE ALL ON FUNCTION public.set_pdv_admin_pin(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_pdv_admin_pin(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.pdv_admin_pin_status()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.app_is_admin(auth.uid())
    THEN COALESCE((SELECT jsonb_build_object('configured', true, 'updated_at', updated_at) FROM public.pdv_admin_pin WHERE id = 1),
                  jsonb_build_object('configured', false))
    ELSE NULL END;
$$;
REVOKE ALL ON FUNCTION public.pdv_admin_pin_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pdv_admin_pin_status() TO authenticated;

-- Verificação: só a Edge Function (service role) chama. Bloqueia após 5 erros em 15 min.
CREATE OR REPLACE FUNCTION public.pdv_verify_pin(_user UUID, _pin TEXT, _context JSONB DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_hash TEXT; v_fail INTEGER; v_token UUID; v_exp TIMESTAMPTZ;
BEGIN
  SELECT count(*) INTO v_fail FROM public.pdv_pin_attempts
   WHERE user_id = _user AND success = FALSE AND created_at > now() - interval '15 minutes';
  IF v_fail >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_minutes', 15);
  END IF;

  SELECT pin_hash INTO v_hash FROM public.pdv_admin_pin WHERE id = 1;
  IF v_hash IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'PIN_NOT_SET');
  END IF;

  IF extensions.crypt(COALESCE(_pin, ''), v_hash) = v_hash THEN
    DELETE FROM public.pdv_pin_attempts WHERE user_id = _user AND success = FALSE;
    INSERT INTO public.pdv_pin_attempts (user_id, success) VALUES (_user, TRUE);
    v_exp := now() + interval '60 minutes';
    INSERT INTO public.pdv_release_tokens (requested_by, context, expires_at)
    VALUES (_user, _context, v_exp) RETURNING id INTO v_token;
    -- Trilha para os painéis de descontos (não pode derrubar a validação do PIN).
    BEGIN
      INSERT INTO public.pdv_discount_authorizations (requested_by, original_price, discounted_price, status, sku, authorized_at)
      VALUES (_user, COALESCE((_context->>'total_value')::numeric, 0), COALESCE((_context->>'total_value')::numeric, 0),
              'approved', COALESCE((SELECT string_agg(value, ', ') FROM jsonb_array_elements_text(COALESCE(_context->'skus', '[]'::jsonb))), ''), now());
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    RETURN jsonb_build_object('ok', true, 'token', v_token, 'expires_at', v_exp);
  END IF;

  INSERT INTO public.pdv_pin_attempts (user_id, success) VALUES (_user, FALSE);
  RETURN jsonb_build_object('ok', false, 'reason', 'INVALID', 'remaining', GREATEST(0, 4 - v_fail));
END $$;
REVOKE ALL ON FUNCTION public.pdv_verify_pin(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pdv_verify_pin(UUID, TEXT, JSONB) TO service_role;

-- Migra o PIN que estava em texto puro em system_settings e apaga o original.
DO $$
DECLARE v TEXT;
BEGIN
  SELECT value INTO v FROM public.system_settings WHERE key = 'pdv_admin_pin' LIMIT 1;
  IF v IS NOT NULL AND length(v) >= 4 AND NOT EXISTS (SELECT 1 FROM public.pdv_admin_pin) THEN
    INSERT INTO public.pdv_admin_pin (id, pin_hash) VALUES (1, extensions.crypt(v, extensions.gen_salt('bf', 10)));
  END IF;
  DELETE FROM public.system_settings WHERE key = 'pdv_admin_pin';
END $$;
