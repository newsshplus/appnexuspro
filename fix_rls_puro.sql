DROP POLICY IF EXISTS "Allow anon read on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow public read on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow anon all on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow authenticated all on seller_goals" ON seller_goals;
ALTER TABLE seller_goals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON seller_goals FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON seller_goals FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');
DROP POLICY IF EXISTS "Allow anon read on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow public read on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow anon all on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow authenticated all on commission_rates" ON commission_rates;
ALTER TABLE commission_rates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON commission_rates FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON commission_rates FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');
DROP POLICY IF EXISTS "Allow anon read on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow public read on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow anon all on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated all on system_settings" ON system_settings;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON system_settings FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON system_settings FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');
DROP POLICY IF EXISTS "Allow anon read on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow public read on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow anon all on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow authenticated all on sales_orders" ON sales_orders;
ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON sales_orders FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON sales_orders FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');
DROP POLICY IF EXISTS "Allow anon read on seller_assignments" ON seller_assignments;
DROP POLICY IF EXISTS "Allow public read on seller_assignments" ON seller_assignments;
DROP POLICY IF EXISTS "Allow anon all on seller_assignments" ON seller_assignments;
DROP POLICY IF EXISTS "Allow authenticated all on seller_assignments" ON seller_assignments;
ALTER TABLE seller_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON seller_assignments FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON seller_assignments FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');
DROP POLICY IF EXISTS "Allow anon read on seller_categories" ON seller_categories;
DROP POLICY IF EXISTS "Allow public read on seller_categories" ON seller_categories;
DROP POLICY IF EXISTS "Allow anon all on seller_categories" ON seller_categories;
DROP POLICY IF EXISTS "Allow authenticated all on seller_categories" ON seller_categories;
ALTER TABLE seller_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON seller_categories FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON seller_categories FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');
INSERT INTO system_settings (key, value, updated_at) VALUES
  ('ai_model', 'groq/compound-mini', NOW()),
  ('groq_api_key', '', NOW()),
  ('grok_api_key', '', NOW()),
  ('openai_api_key', '', NOW()),
  ('gemini_api_key', '', NOW()),
  ('sheets_url', '', NOW()),
  ('sheets_gid', '0', NOW()),
  ('magento_url', '', NOW()),
  ('magento_username', '', NOW()),
  ('magento_password', '', NOW()),
  ('magento_access_token', '', NOW())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
DROP FUNCTION IF EXISTS refresh_ai_tokens(UUID);
CREATE OR REPLACE FUNCTION refresh_ai_tokens(p_user_id UUID)
RETURNS void AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM ai_tokens
    WHERE user_id = p_user_id
    AND month = EXTRACT(MONTH FROM CURRENT_DATE)
    AND year = EXTRACT(YEAR FROM CURRENT_DATE)
  ) THEN
    INSERT INTO ai_tokens (user_id, month, year, tokens_remaining, analyses_per_day)
    VALUES (p_user_id, EXTRACT(MONTH FROM CURRENT_DATE), EXTRACT(YEAR FROM CURRENT_DATE), 10, 5);
  END IF;
END;
$$ LANGUAGE plpgsql;