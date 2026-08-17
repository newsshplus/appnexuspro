
-- Replace "USING true / WITH CHECK true" write policies with auth.uid() IS NOT NULL checks

-- magento_competitor_prices
DROP POLICY IF EXISTS "Authenticated manage magento_competitor_prices" ON public.magento_competitor_prices;
CREATE POLICY "Authenticated read magento_competitor_prices" ON public.magento_competitor_prices FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write magento_competitor_prices" ON public.magento_competitor_prices FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated update magento_competitor_prices" ON public.magento_competitor_prices FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated delete magento_competitor_prices" ON public.magento_competitor_prices FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

-- magento_inventory
DROP POLICY IF EXISTS "Authenticated manage magento_inventory" ON public.magento_inventory;
CREATE POLICY "Authenticated read magento_inventory" ON public.magento_inventory FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write magento_inventory" ON public.magento_inventory FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated update magento_inventory" ON public.magento_inventory FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Authenticated delete magento_inventory" ON public.magento_inventory FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

-- product_info_cache insert
DROP POLICY IF EXISTS "Authenticated insert product_info_cache" ON public.product_info_cache;
CREATE POLICY "Authenticated insert product_info_cache" ON public.product_info_cache FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
