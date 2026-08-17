
-- abandoned_carts insert
DROP POLICY IF EXISTS "Users can insert abandoned_carts" ON public.abandoned_carts;
CREATE POLICY "Users can insert abandoned_carts" ON public.abandoned_carts FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

-- ecommerce_settings
DROP POLICY IF EXISTS "Users can insert their own settings" ON public.ecommerce_settings;
CREATE POLICY "Users can insert their own settings" ON public.ecommerce_settings FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

-- freight_records
DROP POLICY IF EXISTS "Authenticated users can insert freight_records" ON public.freight_records;
CREATE POLICY "Authenticated users can insert freight_records" ON public.freight_records FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

-- inventory_settings
DROP POLICY IF EXISTS "Allow authenticated manage settings" ON public.inventory_settings;
CREATE POLICY "Authenticated read inventory_settings" ON public.inventory_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write inventory_settings" ON public.inventory_settings FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated update inventory_settings" ON public.inventory_settings FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated delete inventory_settings" ON public.inventory_settings FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

-- products
DROP POLICY IF EXISTS "Allow authenticated manage products" ON public.products;
CREATE POLICY "Authenticated read products" ON public.products FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write products" ON public.products FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated update products" ON public.products FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated delete products" ON public.products FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

-- reclame_aqui_complaints
DROP POLICY IF EXISTS "Authenticated can update RA cache" ON public.reclame_aqui_complaints;
DROP POLICY IF EXISTS "Authenticated can write RA cache" ON public.reclame_aqui_complaints;
CREATE POLICY "Authenticated can write RA cache" ON public.reclame_aqui_complaints FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated can update RA cache" ON public.reclame_aqui_complaints FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
