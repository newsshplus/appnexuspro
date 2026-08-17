
-- ecommerce_settings: drop overly broad policies
DROP POLICY IF EXISTS "Users can view their own settings" ON public.ecommerce_settings;
DROP POLICY IF EXISTS "Users can update their own settings" ON public.ecommerce_settings;

-- system_settings
DROP POLICY IF EXISTS "Anyone can read system settings" ON public.system_settings;
DROP POLICY IF EXISTS "Public can read system settings" ON public.system_settings;
DROP POLICY IF EXISTS "system_settings_select" ON public.system_settings;
DROP POLICY IF EXISTS "Authenticated can read system settings" ON public.system_settings;
DROP POLICY IF EXISTS "Admins manage system settings" ON public.system_settings;
CREATE POLICY "Authenticated can read system settings" ON public.system_settings
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage system settings" ON public.system_settings
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
REVOKE SELECT ON public.system_settings FROM anon;

-- magento_abandoned_carts: admin-only read
DROP POLICY IF EXISTS "Authenticated users can view abandoned carts" ON public.magento_abandoned_carts;
DROP POLICY IF EXISTS "magento_abandoned_carts_select" ON public.magento_abandoned_carts;
CREATE POLICY "Admins view abandoned carts" ON public.magento_abandoned_carts
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- magento_orders: admin-only read
DROP POLICY IF EXISTS "Authenticated users can view orders" ON public.magento_orders;
DROP POLICY IF EXISTS "magento_orders_select" ON public.magento_orders;
CREATE POLICY "Admins view magento orders" ON public.magento_orders
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- sales_orders: authenticated read, admin writes
DROP POLICY IF EXISTS "Public can read sales orders" ON public.sales_orders;
DROP POLICY IF EXISTS "Public can insert sales orders" ON public.sales_orders;
DROP POLICY IF EXISTS "Public can update sales orders" ON public.sales_orders;
DROP POLICY IF EXISTS "Public can delete sales orders" ON public.sales_orders;
DROP POLICY IF EXISTS "sales_orders_select" ON public.sales_orders;
DROP POLICY IF EXISTS "sales_orders_insert" ON public.sales_orders;
DROP POLICY IF EXISTS "sales_orders_update" ON public.sales_orders;
DROP POLICY IF EXISTS "sales_orders_delete" ON public.sales_orders;
CREATE POLICY "Authenticated read sales orders" ON public.sales_orders
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins insert sales orders" ON public.sales_orders
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins update sales orders" ON public.sales_orders
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins delete sales orders" ON public.sales_orders
  FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));
REVOKE ALL ON public.sales_orders FROM anon;

-- fiscal_items: admin writes
DROP POLICY IF EXISTS "Public can insert fiscal items" ON public.fiscal_items;
DROP POLICY IF EXISTS "Public can update fiscal items" ON public.fiscal_items;
DROP POLICY IF EXISTS "Public can delete fiscal items" ON public.fiscal_items;
DROP POLICY IF EXISTS "fiscal_items_insert" ON public.fiscal_items;
DROP POLICY IF EXISTS "fiscal_items_update" ON public.fiscal_items;
DROP POLICY IF EXISTS "fiscal_items_delete" ON public.fiscal_items;
CREATE POLICY "Admins insert fiscal items" ON public.fiscal_items
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins update fiscal items" ON public.fiscal_items
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins delete fiscal items" ON public.fiscal_items
  FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- ncm_directory: admin writes
DROP POLICY IF EXISTS "Public can insert ncm" ON public.ncm_directory;
DROP POLICY IF EXISTS "Public can delete ncm" ON public.ncm_directory;
DROP POLICY IF EXISTS "ncm_directory_insert" ON public.ncm_directory;
DROP POLICY IF EXISTS "ncm_directory_delete" ON public.ncm_directory;
CREATE POLICY "Admins insert ncm" ON public.ncm_directory
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins delete ncm" ON public.ncm_directory
  FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- tipi_ncm: admin writes
DROP POLICY IF EXISTS "Public can insert tipi" ON public.tipi_ncm;
DROP POLICY IF EXISTS "Public can delete tipi" ON public.tipi_ncm;
DROP POLICY IF EXISTS "tipi_ncm_insert" ON public.tipi_ncm;
DROP POLICY IF EXISTS "tipi_ncm_delete" ON public.tipi_ncm;
CREATE POLICY "Admins insert tipi" ON public.tipi_ncm
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins delete tipi" ON public.tipi_ncm
  FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Fix function search_path
CREATE OR REPLACE FUNCTION public.get_product_sales_agg(p_sku text, p_date date)
 RETURNS TABLE(sold_count integer, revenue numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT 
    COALESCE(SUM(qty_ordered)::INTEGER, 0),
    COALESCE(SUM(row_total)::NUMERIC, 0)
  FROM magento_order_items oi
  JOIN magento_orders o ON oi.order_id = o.id
  WHERE oi.sku = p_sku AND o.order_date::DATE = p_date;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_coupon_usage_agg(p_coupon text, p_date date)
 RETURNS TABLE(uses_count integer, discount_amount numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT 
    COUNT(*)::INTEGER,
    COALESCE(SUM(m.discount_amount)::NUMERIC, 0)
  FROM public.magento_orders m
  WHERE UPPER(m.coupon_code) = UPPER(p_coupon) 
    AND m.order_date::DATE = p_date;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.days_in_month(p_year integer, p_month integer)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT EXTRACT(DAY FROM (make_date(p_year, p_month, 1) + interval '1 month - 1 day'))::integer;
$function$;

-- Restrict SECURITY DEFINER function execution to authenticated only
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.refresh_ai_tokens(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_product_sales_agg(text, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_coupon_usage_agg(text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_ai_tokens(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_product_sales_agg(text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_coupon_usage_agg(text, date) TO authenticated;
