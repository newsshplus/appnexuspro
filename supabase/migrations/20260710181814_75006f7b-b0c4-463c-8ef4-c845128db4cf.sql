
-- Tighten RLS: restrict broad SELECT policies + revoke EXECUTE from SECURITY DEFINER helpers

-- freight_edit_logs: admin-only SELECT
DROP POLICY IF EXISTS "Authenticated users can read freight_edit_logs" ON public.freight_edit_logs;
CREATE POLICY "Admins can read freight_edit_logs"
  ON public.freight_edit_logs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- freight_records: admin OR assigned seller (via seller_assignments.seller_name = vendedor)
DROP POLICY IF EXISTS "Authenticated users can read freight_records" ON public.freight_records;
CREATE POLICY "Admin or assigned seller can read freight_records"
  ON public.freight_records FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.seller_assignments sa
      WHERE sa.user_id = auth.uid() AND sa.seller_name = public.freight_records.vendedor
    )
  );

-- magento_abandoned_carts: drop blanket auth SELECT (admin policy already exists)
DROP POLICY IF EXISTS "Allow authenticated read for magento_abandoned_carts" ON public.magento_abandoned_carts;

-- sales_orders: admin OR assigned seller (vendedora)
DROP POLICY IF EXISTS "Authenticated read sales orders" ON public.sales_orders;
CREATE POLICY "Admin or assigned seller can read sales_orders"
  ON public.sales_orders FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.seller_assignments sa
      WHERE sa.user_id = auth.uid() AND sa.seller_name = public.sales_orders.vendedora
    )
  );

-- sales_validations: admin OR the validator themselves
DROP POLICY IF EXISTS "Authenticated can read validations" ON public.sales_validations;
CREATE POLICY "Admin or validator can read sales_validations"
  ON public.sales_validations FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR validated_by = auth.uid()
  );

-- SECURITY DEFINER functions: revoke EXECUTE from public roles.
-- has_role stays executable (used inside RLS policies).
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_ai_tokens(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_coupon_usage_agg(text, date) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_product_sales_agg(text, date) FROM PUBLIC, anon, authenticated;
