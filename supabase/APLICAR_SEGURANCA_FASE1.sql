-- ==============================================================
-- FASE 1 / SEGURANÇA — cole TUDO no Supabase > SQL Editor e clique em Run.
-- Ordem de implantação (veja docs-planos/SEGURANCA_FASE1.md):
--   1) publicar as funções  2) publicar o frontend  3) rodar este SQL  4) testar
-- Seguro rodar mais de uma vez (idempotente). Não depende de has_role.
-- ==============================================================

-- >>> supabase/migrations/20261101_security_a_helpers_pin.sql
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

-- >>> supabase/migrations/20261101b_security_b_whatsapp_secrets.sql
-- ============================================================================
-- FASE 1 / SEGURANÇA — Parte B: segredos das caixas de WhatsApp fora da tabela pública
-- APLICAR SOMENTE DEPOIS de publicar as funções whatsapp-send e whatsapp-webhook novas
-- (elas passam a ler os segredos de whatsapp_inbox_secrets, com reserva nas colunas antigas).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_inbox_secrets (
  inbox_id UUID PRIMARY KEY REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  evolution_api_key TEXT,
  webhook_secret TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_inbox_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_inbox_secrets FROM anon, authenticated;   -- só service role

-- Copia o que existe hoje e limpa as colunas antigas (as colunas continuam, vazias, por compatibilidade).
INSERT INTO public.whatsapp_inbox_secrets (inbox_id, evolution_api_key, webhook_secret)
SELECT id, evolution_api_key, webhook_secret FROM public.whatsapp_inboxes
ON CONFLICT (inbox_id) DO NOTHING;

ALTER TABLE public.whatsapp_inboxes ALTER COLUMN evolution_api_key DROP NOT NULL;
UPDATE public.whatsapp_inboxes i SET evolution_api_key = NULL, webhook_secret = NULL
 WHERE EXISTS (SELECT 1 FROM public.whatsapp_inbox_secrets s WHERE s.inbox_id = i.id);

-- RPCs (somente admin) -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_whatsapp_inbox(_name TEXT, _url TEXT, _key TEXT, _instance TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id UUID; v_secret TEXT;
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  IF COALESCE(_name,'') = '' OR COALESCE(_url,'') = '' OR COALESCE(_key,'') = '' OR COALESCE(_instance,'') = '' THEN
    RAISE EXCEPTION 'Preencha todos os campos';
  END IF;
  v_secret := encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO public.whatsapp_inboxes (organization_id, name, evolution_api_url, instance_name, status)
  VALUES ('00000000-0000-0000-0000-000000000000', _name, regexp_replace(_url, '/+$', ''), _instance, 'disconnected')
  RETURNING id INTO v_id;
  INSERT INTO public.whatsapp_inbox_secrets (inbox_id, evolution_api_key, webhook_secret) VALUES (v_id, _key, v_secret);
  RETURN jsonb_build_object('id', v_id, 'webhook_secret', v_secret);
END $$;

CREATE OR REPLACE FUNCTION public.list_whatsapp_inbox_webhooks()
RETURNS TABLE (inbox_id UUID, webhook_secret TEXT) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  RETURN QUERY SELECT s.inbox_id, s.webhook_secret FROM public.whatsapp_inbox_secrets s;
END $$;

CREATE OR REPLACE FUNCTION public.set_whatsapp_inbox_key(_inbox UUID, _key TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  UPDATE public.whatsapp_inbox_secrets SET evolution_api_key = _key, updated_at = now() WHERE inbox_id = _inbox;
END $$;

CREATE OR REPLACE FUNCTION public.rotate_whatsapp_webhook_secret(_inbox UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_secret TEXT;
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  v_secret := encode(extensions.gen_random_bytes(24), 'hex');
  UPDATE public.whatsapp_inbox_secrets SET webhook_secret = v_secret, updated_at = now() WHERE inbox_id = _inbox;
  RETURN v_secret;
END $$;

REVOKE ALL ON FUNCTION public.create_whatsapp_inbox(TEXT,TEXT,TEXT,TEXT), public.list_whatsapp_inbox_webhooks(),
                       public.set_whatsapp_inbox_key(UUID,TEXT), public.rotate_whatsapp_webhook_secret(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_inbox(TEXT,TEXT,TEXT,TEXT), public.list_whatsapp_inbox_webhooks(),
                          public.set_whatsapp_inbox_key(UUID,TEXT), public.rotate_whatsapp_webhook_secret(UUID) TO authenticated;

-- >>> supabase/migrations/20261101c_security_c_rls.sql
-- ============================================================================
-- FASE 1 / SEGURANÇA — Parte C: RLS por papel (remove acesso anônimo e políticas USING(true) de escrita)
-- Pré-requisito: Parte A aplicada (funções app_is_admin, app_can_upload, app_is_sensitive_setting).
-- Substitui TODAS as políticas existentes das tabelas listadas pela matriz abaixo.
-- Idempotente. A service role (Edge Functions) continua ignorando RLS.
--
-- Modos de leitura (r):  auth = qualquer usuário logado | admin | own:<coluna> = dono ou admin | settings = regra especial
-- Modos de escrita (w):  admin | upload (admin/financeiro/can_upload) | auth = qualquer logado | own:<coluna> | none
-- ============================================================================

DO $$
DECLARE
  t RECORD; pol RECORD;
  r_sql TEXT; w_cond TEXT; own_col TEXT;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    -- Segurança / identidade
    ('system_settings',          'settings',        'admin'),
    ('user_roles',               'own:user_id',     'admin'),
    ('user_menu_permissions',    'own:user_id',     'admin'),
    ('profiles',                 'auth',            'own:id'),
    ('ai_tokens',                'own:user_id',     'own:user_id'),
    ('activity_logs',            'own:user_id',     'own:user_id'),
    ('notifications',            'auth',            'admin'),
    ('notification_reads',       'own:user_id',     'own:user_id'),
    ('notification_targets',     'own:user_id',     'admin'),
    -- Cadastros e metas: todos leem, só admin altera
    ('seller_assignments',       'auth',            'admin'),
    ('seller_categories',        'auth',            'admin'),
    ('seller_goals',             'auth',            'admin'),
    ('commission_rates',         'auth',            'admin'),
    ('collective_goals',         'auth',            'admin'),
    ('seller_coupons',           'auth',            'admin'),
    ('custom_links',             'auth',            'admin'),
    ('ai_model_registry',        'auth',            'admin'),
    ('ecommerce_settings',       'auth',            'admin'),
    ('inventory_settings',       'auth',            'admin'),
    ('transportadoras_catalog',  'auth',            'admin'),
    ('ncm_directory',            'auth',            'admin'),
    ('tipi_ncm',                 'auth',            'admin'),
    -- Dados comerciais importados: todos leem; grava admin/financeiro/can_upload
    ('sales_orders',             'auth',            'upload'),
    ('sales',                    'auth',            'upload'),
    ('purchases',                'auth',            'upload'),
    ('sales_validations',        'auth',            'audit'),
    ('fiscal_items',             'auth',            'upload'),
    ('google_feed_products',     'auth',            'upload'),
    ('import_cost_snapshots',    'auth',            'upload'),
    ('product_info_cache',       'auth',            'upload'),
    ('products',                 'auth',            'upload'),
    ('reclame_aqui_complaints',  'auth',            'upload'),
    ('magento_orders',           'auth',            'upload'),
    ('magento_order_items',      'auth',            'upload'),
    ('magento_product_reports',  'auth',            'upload'),
    ('magento_search_terms',     'auth',            'upload'),
    ('magento_coupons_usage',    'auth',            'upload'),
    ('magento_inventory',        'auth',            'upload'),
    ('magento_inventory_logs',   'auth',            'upload'),
    -- Operacionais com escrita pelo navegador (REVISAR na fase 2: mover escrita para funções)
    ('abandoned_carts',          'auth',            'auth'),
    ('magento_abandoned_carts',  'auth',            'auth'),
    ('follow_ups',               'auth',            'auth'),
    ('magento_competitor_prices','auth',            'auth'),
    ('ecommerce_ai_forecasts',   'auth',            'auth'),
    ('freight_records',          'auth',            'auth'),
    ('freight_edit_logs',        'auth',            'auth'),
    -- Trilhas do PDV (gravadas só pelas funções/servidor)
    ('pdv_discount_authorizations','auth',          'none'),
    ('pdv_pedidos_assistidos',   'auth',            'admin')
  ) AS x(tbl, r, w)
  LOOP
    IF to_regclass('public.' || t.tbl) IS NULL THEN
      RAISE NOTICE 'tabela % não existe; ignorada', t.tbl; CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tbl);
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t.tbl LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, t.tbl);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t.tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t.tbl);

    -- Leitura
    IF t.r = 'auth' THEN
      r_sql := 'true';
    ELSIF t.r = 'settings' THEN
      r_sql := 'public.app_is_admin(auth.uid()) OR NOT public.app_is_sensitive_setting(key)';
    ELSIF t.r LIKE 'own:%' THEN
      own_col := split_part(t.r, ':', 2);
      r_sql := format('%I = auth.uid() OR public.app_is_admin(auth.uid())', own_col);
    ELSE
      r_sql := 'public.app_is_admin(auth.uid())';
    END IF;
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%s)', 'rls_' || t.tbl || '_select', t.tbl, r_sql);

    -- Escrita
    IF t.w = 'none' THEN CONTINUE; END IF;
    IF t.w = 'admin' THEN
      w_cond := 'public.app_is_admin(auth.uid())';
    ELSIF t.w = 'upload' THEN
      w_cond := 'public.app_can_upload(auth.uid())';
    ELSIF t.w = 'audit' THEN
      w_cond := 'public.app_can_audit(auth.uid())';
    ELSIF t.w = 'auth' THEN
      w_cond := 'true';
    ELSE  -- own:<coluna>
      own_col := split_part(t.w, ':', 2);
      w_cond := format('%I = auth.uid() OR public.app_is_admin(auth.uid())', own_col);
    END IF;
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', 'rls_' || t.tbl || '_insert', t.tbl, w_cond);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', 'rls_' || t.tbl || '_update', t.tbl, w_cond, w_cond);
    -- Exclusão: dono-escreve não apaga; apenas admin (ou a própria regra quando não é "own")
    IF t.w LIKE 'own:%' THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.app_is_admin(auth.uid()))', 'rls_' || t.tbl || '_delete', t.tbl);
    ELSE
      EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (%s)', 'rls_' || t.tbl || '_delete', t.tbl, w_cond);
    END IF;
  END LOOP;
END $$;

-- WhatsApp: acesso só a quem tem permissão na caixa (ou admin) ------------------------------------
CREATE OR REPLACE FUNCTION public.app_can_read_inbox(_uid UUID, _inbox UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_is_admin(_uid)
      OR EXISTS (SELECT 1 FROM public.whatsapp_inbox_permissions p
                  WHERE p.user_id = _uid AND p.inbox_id = _inbox AND COALESCE(p.can_read, TRUE));
$$;
GRANT EXECUTE ON FUNCTION public.app_can_read_inbox(UUID, UUID) TO authenticated, service_role;

DO $$
DECLARE tbl TEXT; pol RECORD;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['whatsapp_inboxes','whatsapp_conversations','whatsapp_messages','whatsapp_inbox_permissions'] LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, tbl);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', tbl);
  END LOOP;
END $$;

-- Caixas: veem as suas; admin gerencia
CREATE POLICY rls_wa_inboxes_select ON public.whatsapp_inboxes FOR SELECT TO authenticated USING (public.app_can_read_inbox(auth.uid(), id));
CREATE POLICY rls_wa_inboxes_insert ON public.whatsapp_inboxes FOR INSERT TO authenticated WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_inboxes_update ON public.whatsapp_inboxes FOR UPDATE TO authenticated USING (public.app_is_admin(auth.uid())) WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_inboxes_delete ON public.whatsapp_inboxes FOR DELETE TO authenticated USING (public.app_is_admin(auth.uid()));

-- Conversas: leem/atualizam (zerar não lidas, status) quem tem acesso à caixa; criação/mensagens vêm das funções
CREATE POLICY rls_wa_conv_select ON public.whatsapp_conversations FOR SELECT TO authenticated USING (public.app_can_read_inbox(auth.uid(), inbox_id));
CREATE POLICY rls_wa_conv_update ON public.whatsapp_conversations FOR UPDATE TO authenticated
  USING (public.app_can_read_inbox(auth.uid(), inbox_id)) WITH CHECK (public.app_can_read_inbox(auth.uid(), inbox_id));
CREATE POLICY rls_wa_conv_delete ON public.whatsapp_conversations FOR DELETE TO authenticated USING (public.app_is_admin(auth.uid()));

-- Mensagens: somente leitura pelo navegador
CREATE POLICY rls_wa_msg_select ON public.whatsapp_messages FOR SELECT TO authenticated USING (public.app_can_read_inbox(auth.uid(), inbox_id));
CREATE POLICY rls_wa_msg_delete ON public.whatsapp_messages FOR DELETE TO authenticated USING (public.app_is_admin(auth.uid()));

-- Permissões por caixa: cada um vê as próprias; admin gerencia
CREATE POLICY rls_wa_perm_select ON public.whatsapp_inbox_permissions FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_perm_insert ON public.whatsapp_inbox_permissions FOR INSERT TO authenticated WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_perm_update ON public.whatsapp_inbox_permissions FOR UPDATE TO authenticated USING (public.app_is_admin(auth.uid())) WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_perm_delete ON public.whatsapp_inbox_permissions FOR DELETE TO authenticated USING (public.app_is_admin(auth.uid()));

-- Views: passam a respeitar a RLS de quem consulta e saem do alcance anônimo --------------------------------
DO $$
DECLARE v RECORD;
BEGIN
  FOR v IN SELECT viewname FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'vw\_%' LOOP
    BEGIN EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v.viewname); EXCEPTION WHEN OTHERS THEN NULL; END;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', v.viewname);
  END LOOP;
END $$;

-- Tabelas criadas nesta sessão: garante que o acesso anônimo não existe ------------------------------------
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['pdv_orders','pdv_discount_requests','pdv_discount_authorizations','cart_recovery_log','pdv_pedidos_assistidos'] LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', tbl);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- AUDITORIA (rode depois para conferir; as consultas não alteram nada)
--
-- 1) Políticas que ainda liberam acesso anônimo ou total:
--    SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
--      FROM pg_policies
--     WHERE schemaname = 'public'
--       AND ( 'anon' = ANY(roles) OR roles = '{public}' OR qual = 'true' OR with_check = 'true')
--     ORDER BY tablename, policyname;
--
-- 2) Tabelas do schema public SEM RLS:
--    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--     WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity ORDER BY 1;
--
-- 3) Tabelas com privilégio para anon:
--    SELECT table_name, string_agg(privilege_type, ',') FROM information_schema.role_table_grants
--     WHERE grantee = 'anon' AND table_schema = 'public' GROUP BY 1 ORDER BY 1;
-- ============================================================================

