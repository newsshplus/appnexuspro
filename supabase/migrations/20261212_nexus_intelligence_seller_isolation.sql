-- Nexus Intelligence: isolamento de dados comerciais por vendedor.
-- Esta migration substitui políticas permissivas existentes sem alterar registos ou cálculos.
-- Vendedores sem atribuições explícitas ficam sem acesso a vendas (fail closed).

CREATE OR REPLACE FUNCTION public.nexus_is_admin(_uid UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
     AND _uid = auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.user_roles
        WHERE user_id = _uid AND role::text = 'admin'
     );
$$;

CREATE OR REPLACE FUNCTION public.nexus_can_upload(_uid UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
     AND _uid = auth.uid()
     AND (
       EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text IN ('admin', 'financeiro', 'gerente'))
       OR EXISTS (
         SELECT 1 FROM public.user_menu_permissions
          WHERE user_id = _uid AND menu_key = 'can_upload' AND allowed IS TRUE
       )
     );
$$;

CREATE OR REPLACE FUNCTION public.nexus_can_audit(_uid UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
     AND _uid = auth.uid()
     AND (
       EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text IN ('admin', 'gerente'))
       OR EXISTS (
         SELECT 1 FROM public.user_menu_permissions
          WHERE user_id = _uid AND menu_key = 'can_audit_orders' AND allowed IS TRUE
       )
     );
$$;

CREATE OR REPLACE FUNCTION public.nexus_can_read_sales_order(
  _uid UUID,
  _seller_name TEXT,
  _category_name TEXT
)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _uid IS NULL OR _uid IS DISTINCT FROM auth.uid() THEN FALSE
    WHEN public.nexus_is_admin(_uid)
      OR public.nexus_can_audit(_uid)
      OR public.nexus_can_upload(_uid) THEN TRUE
    WHEN NULLIF(BTRIM(COALESCE(_seller_name, '')), '') IS NULL THEN FALSE
    ELSE EXISTS (
      SELECT 1
        FROM public.user_roles r
        JOIN public.seller_assignments sa ON sa.user_id = r.user_id
        LEFT JOIN public.seller_categories sc ON sc.id = sa.category_id
       WHERE r.user_id = _uid
         AND r.role::text IN ('seller', 'user')
         AND LOWER(BTRIM(sa.seller_name)) = LOWER(BTRIM(_seller_name))
         AND (
           sa.category_id IS NULL
           OR LOWER(BTRIM(COALESCE(sc.name, ''))) = LOWER(BTRIM(COALESCE(_category_name, '')))
         )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.nexus_can_read_magento_order(
  _uid UUID,
  _magento_order_id TEXT,
  _increment_id TEXT
)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _uid IS NULL OR _uid IS DISTINCT FROM auth.uid() THEN FALSE
    WHEN public.nexus_is_admin(_uid)
      OR public.nexus_can_audit(_uid)
      OR public.nexus_can_upload(_uid) THEN TRUE
    ELSE EXISTS (
      SELECT 1
        FROM public.sales_orders so
       WHERE (
         (NULLIF(BTRIM(COALESCE(_magento_order_id, '')), '') IS NOT NULL
           AND BTRIM(so.magento_order_id) = BTRIM(_magento_order_id))
         OR
         (NULLIF(BTRIM(COALESCE(_increment_id, '')), '') IS NOT NULL
           AND BTRIM(so.numero_pedido) = BTRIM(_increment_id))
       )
         AND public.nexus_can_read_sales_order(_uid, so.vendedora, so.categoria)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.nexus_can_read_seller_category(_uid UUID, _category_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
     AND _uid = auth.uid()
     AND (
       public.nexus_is_admin(_uid)
       OR EXISTS (
         SELECT 1 FROM public.seller_assignments
          WHERE user_id = _uid AND category_id = _category_id
       )
     );
$$;

REVOKE ALL ON FUNCTION public.nexus_is_admin(UUID),
  public.nexus_can_upload(UUID),
  public.nexus_can_audit(UUID),
  public.nexus_can_read_sales_order(UUID, TEXT, TEXT),
  public.nexus_can_read_magento_order(UUID, TEXT, TEXT),
  public.nexus_can_read_seller_category(UUID, UUID)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.nexus_is_admin(UUID),
  public.nexus_can_upload(UUID),
  public.nexus_can_audit(UUID),
  public.nexus_can_read_sales_order(UUID, TEXT, TEXT),
  public.nexus_can_read_magento_order(UUID, TEXT, TEXT),
  public.nexus_can_read_seller_category(UUID, UUID)
TO authenticated, service_role;

-- Remover todas as políticas antigas destas tabelas: políticas permissivas combinam-se por OR.
DO $$
DECLARE
  v_table TEXT;
  v_policy RECORD;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'sales_orders',
    'magento_orders',
    'magento_order_items',
    'magento_order_status_history',
    'seller_assignments',
    'seller_categories',
    'user_roles',
    'user_menu_permissions'
  ] LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    FOR v_policy IN
      SELECT policyname FROM pg_policies
       WHERE schemaname = 'public' AND tablename = v_table
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', v_policy.policyname, v_table);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, PUBLIC, authenticated', v_table);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', v_table);
  END LOOP;
END $$;

-- Vendas: admin/auditoria/importação vê o conjunto autorizado; vendedor vê apenas
-- o próprio nome e, quando há categoria atribuída, apenas essa categoria.
CREATE POLICY nexus_sales_orders_select
ON public.sales_orders FOR SELECT TO authenticated
USING (public.nexus_can_read_sales_order(auth.uid(), vendedora, categoria));

CREATE POLICY nexus_sales_orders_insert
ON public.sales_orders FOR INSERT TO authenticated
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_sales_orders_update
ON public.sales_orders FOR UPDATE TO authenticated
USING (public.nexus_can_upload(auth.uid()))
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_sales_orders_delete
ON public.sales_orders FOR DELETE TO authenticated
USING (public.nexus_is_admin(auth.uid()));

-- Magento: vendedor só acede a pedidos que estejam ligados a uma venda atribuída.
CREATE POLICY nexus_magento_orders_select
ON public.magento_orders FOR SELECT TO authenticated
USING (public.nexus_can_read_magento_order(auth.uid(), magento_order_id, increment_id));

CREATE POLICY nexus_magento_orders_insert
ON public.magento_orders FOR INSERT TO authenticated
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_magento_orders_update
ON public.magento_orders FOR UPDATE TO authenticated
USING (public.nexus_can_upload(auth.uid()))
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_magento_orders_delete
ON public.magento_orders FOR DELETE TO authenticated
USING (public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_magento_order_items_select
ON public.magento_order_items FOR SELECT TO authenticated
USING (
  public.nexus_is_admin(auth.uid())
  OR public.nexus_can_audit(auth.uid())
  OR public.nexus_can_upload(auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.magento_orders mo
     WHERE mo.id = order_id
       AND public.nexus_can_read_magento_order(auth.uid(), mo.magento_order_id, mo.increment_id)
  )
);

CREATE POLICY nexus_magento_order_items_insert
ON public.magento_order_items FOR INSERT TO authenticated
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_magento_order_items_update
ON public.magento_order_items FOR UPDATE TO authenticated
USING (public.nexus_can_upload(auth.uid()))
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_magento_order_items_delete
ON public.magento_order_items FOR DELETE TO authenticated
USING (public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_magento_order_status_history_select
ON public.magento_order_status_history FOR SELECT TO authenticated
USING (public.nexus_can_read_magento_order(auth.uid(), magento_order_id, increment_id));

CREATE POLICY nexus_magento_order_status_history_insert
ON public.magento_order_status_history FOR INSERT TO authenticated
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_magento_order_status_history_update
ON public.magento_order_status_history FOR UPDATE TO authenticated
USING (public.nexus_can_upload(auth.uid()))
WITH CHECK (public.nexus_can_upload(auth.uid()));

CREATE POLICY nexus_magento_order_status_history_delete
ON public.magento_order_status_history FOR DELETE TO authenticated
USING (public.nexus_is_admin(auth.uid()));

-- Atribuições e permissões: cada utilizador lê apenas as suas; só admin administra.
CREATE POLICY nexus_seller_assignments_select
ON public.seller_assignments FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_seller_assignments_admin
ON public.seller_assignments FOR ALL TO authenticated
USING (public.nexus_is_admin(auth.uid()))
WITH CHECK (public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_seller_categories_select
ON public.seller_categories FOR SELECT TO authenticated
USING (public.nexus_can_read_seller_category(auth.uid(), id));

CREATE POLICY nexus_seller_categories_admin
ON public.seller_categories FOR ALL TO authenticated
USING (public.nexus_is_admin(auth.uid()))
WITH CHECK (public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_user_roles_select
ON public.user_roles FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_user_roles_admin
ON public.user_roles FOR ALL TO authenticated
USING (public.nexus_is_admin(auth.uid()))
WITH CHECK (public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_user_menu_permissions_select
ON public.user_menu_permissions FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.nexus_is_admin(auth.uid()));

CREATE POLICY nexus_user_menu_permissions_admin
ON public.user_menu_permissions FOR ALL TO authenticated
USING (public.nexus_is_admin(auth.uid()))
WITH CHECK (public.nexus_is_admin(auth.uid()));

COMMENT ON FUNCTION public.nexus_can_read_sales_order(UUID, TEXT, TEXT) IS
'Autorização server-side: admin/auditoria/importação ou vendedor associado ao nome e categoria da venda. Sem atribuição, acesso negado.';
COMMENT ON FUNCTION public.nexus_can_read_magento_order(UUID, TEXT, TEXT) IS
'Autoriza pedido Magento apenas quando ligado a uma venda que o utilizador pode consultar.';
