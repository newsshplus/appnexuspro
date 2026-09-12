-- 1) Primary keys on id
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.oid, c.relname FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='id' AND a.attnum>0 AND NOT a.attisdropped)
      AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid=c.oid AND k.contype='p')
  LOOP
    EXECUTE format('DELETE FROM public.%I a USING public.%I b WHERE a.ctid > b.ctid AND a.id = b.id', r.relname, r.relname);
    BEGIN
      EXECUTE format('ALTER TABLE public.%I ADD PRIMARY KEY (id)', r.relname);
    EXCEPTION WHEN others THEN NULL;
    END;
  END LOOP;
END $$;

-- 2) Dedupe then unique constraints used by syncs
DELETE FROM public.user_roles a USING public.user_roles b WHERE a.ctid > b.ctid AND a.user_id=b.user_id AND a.role=b.role;
DELETE FROM public.system_settings a USING public.system_settings b WHERE a.ctid > b.ctid AND a.key=b.key;
DELETE FROM public.seller_goals a USING public.seller_goals b WHERE a.ctid > b.ctid AND a.vendedor=b.vendedor AND a.canal=b.canal AND a.mes=b.mes AND a.ano=b.ano;
DELETE FROM public.collective_goals a USING public.collective_goals b WHERE a.ctid > b.ctid AND a.nome=b.nome AND a.canal=b.canal AND a.mes=b.mes AND a.ano=b.ano;
DELETE FROM public.commission_rates a USING public.commission_rates b WHERE a.ctid > b.ctid AND a.vendedor=b.vendedor AND a.canal=b.canal;
DELETE FROM public.ai_model_registry a USING public.ai_model_registry b WHERE a.ctid > b.ctid AND a.model_id=b.model_id;
DELETE FROM public.google_feed_products a USING public.google_feed_products b WHERE a.ctid > b.ctid AND a.product_id=b.product_id;
DELETE FROM public.user_menu_permissions a USING public.user_menu_permissions b WHERE a.ctid > b.ctid AND a.user_id=b.user_id AND a.menu_key=b.menu_key;
DELETE FROM public.transportadoras_catalog a USING public.transportadoras_catalog b WHERE a.ctid > b.ctid AND a.nome=b.nome;

ALTER TABLE public.system_settings ADD PRIMARY KEY (key);

CREATE UNIQUE INDEX IF NOT EXISTS user_roles_user_role_uq ON public.user_roles(user_id, role);
CREATE UNIQUE INDEX IF NOT EXISTS sales_orders_numero_pedido_uq ON public.sales_orders(numero_pedido);
CREATE UNIQUE INDEX IF NOT EXISTS seller_goals_uq ON public.seller_goals(vendedor, mes, ano, canal);
CREATE UNIQUE INDEX IF NOT EXISTS collective_goals_uq ON public.collective_goals(nome, canal, mes, ano);
CREATE UNIQUE INDEX IF NOT EXISTS commission_rates_uq ON public.commission_rates(vendedor, canal);
CREATE UNIQUE INDEX IF NOT EXISTS ai_model_registry_uq ON public.ai_model_registry(model_id);
CREATE UNIQUE INDEX IF NOT EXISTS google_feed_products_uq ON public.google_feed_products(product_id);
CREATE UNIQUE INDEX IF NOT EXISTS user_menu_permissions_uq ON public.user_menu_permissions(user_id, menu_key);
CREATE UNIQUE INDEX IF NOT EXISTS transportadoras_catalog_uq ON public.transportadoras_catalog(nome);
CREATE UNIQUE INDEX IF NOT EXISTS magento_inventory_sku_uq ON public.magento_inventory(sku);
CREATE UNIQUE INDEX IF NOT EXISTS magento_orders_uq ON public.magento_orders(magento_order_id);
CREATE UNIQUE INDEX IF NOT EXISTS magento_order_items_uq ON public.magento_order_items(magento_item_id);
CREATE UNIQUE INDEX IF NOT EXISTS magento_abandoned_carts_uq ON public.magento_abandoned_carts(quote_id);
CREATE UNIQUE INDEX IF NOT EXISTS abandoned_carts_uq ON public.abandoned_carts(magento_quote_id);
CREATE UNIQUE INDEX IF NOT EXISTS magento_search_terms_uq ON public.magento_search_terms(term, report_date);
CREATE UNIQUE INDEX IF NOT EXISTS magento_coupons_usage_uq ON public.magento_coupons_usage(coupon_code, report_date);
CREATE UNIQUE INDEX IF NOT EXISTS magento_product_reports_uq ON public.magento_product_reports(sku, report_date);
CREATE UNIQUE INDEX IF NOT EXISTS magento_competitor_prices_uq ON public.magento_competitor_prices(sku);
CREATE UNIQUE INDEX IF NOT EXISTS products_sku_uq ON public.products(sku);
CREATE UNIQUE INDEX IF NOT EXISTS product_info_cache_uq ON public.product_info_cache(ean);
CREATE UNIQUE INDEX IF NOT EXISTS pim_produtos_seo_uq ON public.pim_produtos_seo(sku);
CREATE UNIQUE INDEX IF NOT EXISTS fiscal_items_sku_uq ON public.fiscal_items(sku);
CREATE UNIQUE INDEX IF NOT EXISTS ai_tokens_uq ON public.ai_tokens(user_id, month, year);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_pkey_uq ON public.profiles(id);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_messages_ext_uq ON public.whatsapp_messages(external_message_id);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_conversations_uq ON public.whatsapp_conversations(inbox_id, contact_phone);
CREATE UNIQUE INDEX IF NOT EXISTS seller_coupons_uq ON public.seller_coupons(coupon_code);
CREATE UNIQUE INDEX IF NOT EXISTS ecommerce_settings_user_uq ON public.ecommerce_settings(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS sales_validations_uq ON public.sales_validations(numero_pedido);

-- 3) helpful lookup indexes
CREATE INDEX IF NOT EXISTS sales_orders_data_idx ON public.sales_orders(data_pedido);
CREATE INDEX IF NOT EXISTS sales_orders_vendedora_idx ON public.sales_orders(vendedora);