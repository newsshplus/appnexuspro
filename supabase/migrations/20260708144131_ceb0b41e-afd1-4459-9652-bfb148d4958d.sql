
-- 1) abandoned_carts: remove permissive ALL policy
DROP POLICY IF EXISTS "Authenticated can insert/update abandoned_carts" ON public.abandoned_carts;
DROP POLICY IF EXISTS "Users can update abandoned_carts" ON public.abandoned_carts;
CREATE POLICY "Sellers/admins can update abandoned_carts"
  ON public.abandoned_carts FOR UPDATE TO authenticated
  USING (assigned_seller_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (assigned_seller_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 2) fiscal_items: drop public policies (admin write + authenticated read remain)
DROP POLICY IF EXISTS "Allow public delete fiscal_items" ON public.fiscal_items;
DROP POLICY IF EXISTS "Allow public insert fiscal_items" ON public.fiscal_items;
DROP POLICY IF EXISTS "Allow public read fiscal_items" ON public.fiscal_items;
DROP POLICY IF EXISTS "Allow public update fiscal_items" ON public.fiscal_items;
CREATE POLICY "Authenticated read fiscal_items"
  ON public.fiscal_items FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.fiscal_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fiscal_items TO authenticated;

-- 3) follow_ups: restrict to assigned seller/admin
DROP POLICY IF EXISTS "Users can view follow_ups" ON public.follow_ups;
DROP POLICY IF EXISTS "Users can update follow_ups" ON public.follow_ups;
DROP POLICY IF EXISTS "Users can insert follow_ups" ON public.follow_ups;
CREATE POLICY "Insert related follow_ups"
  ON public.follow_ups FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.abandoned_carts ac
      WHERE ac.id = follow_ups.cart_id
        AND (ac.assigned_seller_id = auth.uid() OR public.has_role(auth.uid(),'admin')))
  );
CREATE POLICY "Update related follow_ups"
  ON public.follow_ups FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.abandoned_carts ac
      WHERE ac.id = follow_ups.cart_id
        AND (ac.assigned_seller_id = auth.uid() OR public.has_role(auth.uid(),'admin')))
  );

-- 4) freight_records: restrict updates to admins
DROP POLICY IF EXISTS "Authenticated users can update freight_records" ON public.freight_records;
CREATE POLICY "Admins can update freight_records"
  ON public.freight_records FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 5) google_feed_products: drop public writes; keep authenticated only
DROP POLICY IF EXISTS "Allow public delete google_feed" ON public.google_feed_products;
DROP POLICY IF EXISTS "Allow public insert google_feed" ON public.google_feed_products;
DROP POLICY IF EXISTS "Allow public read google_feed" ON public.google_feed_products;
CREATE POLICY "Authenticated read google_feed" ON public.google_feed_products FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins write google_feed" ON public.google_feed_products FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admins update google_feed" ON public.google_feed_products FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admins delete google_feed" ON public.google_feed_products FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));
REVOKE ALL ON public.google_feed_products FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.google_feed_products TO authenticated;

-- 6) magento_* / product_info_cache / ecommerce_ai_forecasts: switch role from public to authenticated
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.magento_competitor_prices;
CREATE POLICY "Authenticated manage magento_competitor_prices" ON public.magento_competitor_prices FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.magento_inventory;
CREATE POLICY "Authenticated manage magento_inventory" ON public.magento_inventory FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can view inventory logs" ON public.magento_inventory_logs;
CREATE POLICY "Authenticated view magento_inventory_logs" ON public.magento_inventory_logs FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated users can view order items" ON public.magento_order_items;
CREATE POLICY "Authenticated view magento_order_items" ON public.magento_order_items FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated users can view AI forecasts" ON public.ecommerce_ai_forecasts;
CREATE POLICY "Authenticated view ecommerce_ai_forecasts" ON public.ecommerce_ai_forecasts FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated users can view product info cache" ON public.product_info_cache;
DROP POLICY IF EXISTS "Authenticated users can insert product info cache" ON public.product_info_cache;
CREATE POLICY "Authenticated view product_info_cache" ON public.product_info_cache FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert product_info_cache" ON public.product_info_cache FOR INSERT TO authenticated WITH CHECK (true);

-- 7) magento_orders: add explicit deny-by-omission writes (admin-only)
CREATE POLICY "Admins insert magento_orders" ON public.magento_orders FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admins update magento_orders" ON public.magento_orders FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admins delete magento_orders" ON public.magento_orders FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));

-- 8) ncm_directory: drop public writes
DROP POLICY IF EXISTS "Allow public delete ncm_directory" ON public.ncm_directory;
DROP POLICY IF EXISTS "Allow public insert ncm_directory" ON public.ncm_directory;
DROP POLICY IF EXISTS "Allow public read ncm_directory" ON public.ncm_directory;
CREATE POLICY "Authenticated read ncm_directory" ON public.ncm_directory FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.ncm_directory FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ncm_directory TO authenticated;

-- 9) notifications: fix join bug
DROP POLICY IF EXISTS "Users can read their notifications" ON public.notifications;
CREATE POLICY "Users can read their notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (
    target_type = 'all' OR EXISTS (
      SELECT 1 FROM public.notification_targets nt
      WHERE nt.notification_id = notifications.id AND nt.user_id = auth.uid()
    )
  );

-- 10) sales / purchases: restrict to admins
DROP POLICY IF EXISTS "Allow authenticated manage sales" ON public.sales;
CREATE POLICY "Admins manage sales" ON public.sales FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

DROP POLICY IF EXISTS "Allow authenticated manage purchases" ON public.purchases;
CREATE POLICY "Admins manage purchases" ON public.purchases FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 11) sales_orders: drop public policies
DROP POLICY IF EXISTS "Allow public delete sales_orders" ON public.sales_orders;
DROP POLICY IF EXISTS "Allow public insert sales_orders" ON public.sales_orders;
DROP POLICY IF EXISTS "Allow public read sales_orders" ON public.sales_orders;
DROP POLICY IF EXISTS "Allow public update sales_orders" ON public.sales_orders;
REVOKE ALL ON public.sales_orders FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales_orders TO authenticated;

-- 12) system_settings: remove public read
DROP POLICY IF EXISTS "Anyone can read settings" ON public.system_settings;
REVOKE ALL ON public.system_settings FROM anon;

-- 13) tipi_ncm: drop public writes
DROP POLICY IF EXISTS "Allow public delete tipi_ncm" ON public.tipi_ncm;
DROP POLICY IF EXISTS "Allow public insert tipi_ncm" ON public.tipi_ncm;
DROP POLICY IF EXISTS "Allow public read tipi_ncm" ON public.tipi_ncm;
CREATE POLICY "Authenticated read tipi_ncm" ON public.tipi_ncm FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.tipi_ncm FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tipi_ncm TO authenticated;

-- 14) SECURITY DEFINER functions: revoke public/anon EXECUTE; keep authenticated only where needed
REVOKE ALL ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.days_in_month(integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.refresh_ai_tokens(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_coupon_usage_agg(text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_product_sales_agg(text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
