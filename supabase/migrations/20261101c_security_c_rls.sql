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
