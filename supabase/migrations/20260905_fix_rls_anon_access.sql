-- ============================================
-- FIX CRÍTICO: RLS bloqueando acesso do frontend (anon)
-- ============================================

-- Remove todas as políticas existentes que bloqueiam
DROP POLICY IF EXISTS "Allow anon read on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow public read on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow anon all on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow authenticated all on seller_goals" ON seller_goals;

-- Garante RLS ativado
ALTER TABLE seller_goals ENABLE ROW LEVEL SECURITY;

-- CRÍTICO: Política que permite leitura por QUALQUER papel (anon, authenticated, service_role)
CREATE POLICY "Enable read access for all users" ON seller_goals
  FOR SELECT
  USING (true);

-- Permite escrita para usuários autenticados e service_role
CREATE POLICY "Enable write for authenticated users" ON seller_goals
  FOR ALL
  USING (auth.role() = 'authenticated' OR auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

-- ============================================
-- Repetir para commission_rates
-- ============================================
DROP POLICY IF EXISTS "Allow anon read on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow public read on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow anon all on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow authenticated all on commission_rates" ON commission_rates;

ALTER TABLE commission_rates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read access for all users" ON commission_rates
  FOR SELECT
  USING (true);

CREATE POLICY "Enable write for authenticated users" ON commission_rates
  FOR ALL
  USING (auth.role() = 'authenticated' OR auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

-- ============================================
-- Repetir para system_settings
-- ============================================
DROP POLICY IF EXISTS "Allow anon read on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow public read on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow anon all on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated all on system_settings" ON system_settings;

ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read access for all users" ON system_settings
  FOR SELECT
  USING (true);

CREATE POLICY "Enable write for authenticated users" ON system_settings
  FOR ALL
  USING (auth.role() = 'authenticated' OR auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

-- ============================================
-- Repetir para sales_orders
-- ============================================
DROP POLICY IF EXISTS "Allow anon read on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow public read on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow anon all on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow authenticated all on sales_orders" ON sales_orders;

ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read access for all users" ON sales_orders
  FOR SELECT
  USING (true);

CREATE POLICY "Enable write for authenticated users" ON sales_orders
  FOR ALL
  USING (auth.role() = 'authenticated' OR auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

-- ============================================
-- Repetir para outras tabelas importantes
-- ============================================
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

DROP POLICY IF EXISTS "Allow anon read on freight_records" ON freight_records;
DROP POLICY IF EXISTS "Allow public read on freight_records" ON freight_records;
DROP POLICY IF EXISTS "Allow anon all on freight_records" ON freight_records;
DROP POLICY IF EXISTS "Allow authenticated all on freight_records" ON freight_records;

ALTER TABLE freight_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON freight_records FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON freight_records FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on magento_orders" ON magento_orders;
DROP POLICY IF EXISTS "Allow public read on magento_orders" ON magento_orders;
DROP POLICY IF EXISTS "Allow anon all on magento_orders" ON magento_orders;
DROP POLICY IF EXISTS "Allow authenticated all on magento_orders" ON magento_orders;

ALTER TABLE magento_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON magento_orders FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON magento_orders FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on magento_inventory" ON magento_inventory;
DROP POLICY IF EXISTS "Allow public read on magento_inventory" ON magento_inventory;
DROP POLICY IF EXISTS "Allow anon all on magento_inventory" ON magento_inventory;
DROP POLICY IF EXISTS "Allow authenticated all on magento_inventory" ON magento_inventory;

ALTER TABLE magento_inventory ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON magento_inventory FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON magento_inventory FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on magento_competitor_prices" ON magento_competitor_prices;
DROP POLICY IF EXISTS "Allow public read on magento_competitor_prices" ON magento_competitor_prices;
DROP POLICY IF EXISTS "Allow anon all on magento_competitor_prices" ON magento_competitor_prices;
DROP POLICY IF EXISTS "Allow authenticated all on magento_competitor_prices" ON magento_competitor_prices;

ALTER TABLE magento_competitor_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON magento_competitor_prices FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON magento_competitor_prices FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on magento_abandoned_carts" ON magento_abandoned_carts;
DROP POLICY IF EXISTS "Allow public read on magento_abandoned_carts" ON magento_abandoned_carts;
DROP POLICY IF EXISTS "Allow anon all on magento_abandoned_carts" ON magento_abandoned_carts;
DROP POLICY IF EXISTS "Allow authenticated all on magento_abandoned_carts" ON magento_abandoned_carts;

ALTER TABLE magento_abandoned_carts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON magento_abandoned_carts FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON magento_abandoned_carts FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on abandoned_carts" ON abandoned_carts;
DROP POLICY IF EXISTS "Allow public read on abandoned_carts" ON abandoned_carts;
DROP POLICY IF EXISTS "Allow anon all on abandoned_carts" ON abandoned_carts;
DROP POLICY IF EXISTS "Allow authenticated all on abandoned_carts" ON abandoned_carts;

ALTER TABLE abandoned_carts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON abandoned_carts FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON abandoned_carts FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on google_feed_products" ON google_feed_products;
DROP POLICY IF EXISTS "Allow public read on google_feed_products" ON google_feed_products;
DROP POLICY IF EXISTS "Allow anon all on google_feed_products" ON google_feed_products;
DROP POLICY IF EXISTS "Allow authenticated all on google_feed_products" ON google_feed_products;

ALTER TABLE google_feed_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON google_feed_products FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON google_feed_products FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on products" ON products;
DROP POLICY IF EXISTS "Allow public read on products" ON products;
DROP POLICY IF EXISTS "Allow anon all on products" ON products;
DROP POLICY IF EXISTS "Allow authenticated all on products" ON products;

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON products FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON products FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on activity_logs" ON activity_logs;
DROP POLICY IF EXISTS "Allow public read on activity_logs" ON activity_logs;
DROP POLICY IF EXISTS "Allow anon all on activity_logs" ON activity_logs;
DROP POLICY IF EXISTS "Allow authenticated all on activity_logs" ON activity_logs;

ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON activity_logs FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON activity_logs FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on notifications" ON notifications;
DROP POLICY IF EXISTS "Allow public read on notifications" ON notifications;
DROP POLICY IF EXISTS "Allow anon all on notifications" ON notifications;
DROP POLICY IF EXISTS "Allow authenticated all on notifications" ON notifications;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON notifications FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON notifications FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on ai_tokens" ON ai_tokens;
DROP POLICY IF EXISTS "Allow public read on ai_tokens" ON ai_tokens;
DROP POLICY IF EXISTS "Allow anon all on ai_tokens" ON ai_tokens;
DROP POLICY IF EXISTS "Allow authenticated all on ai_tokens" ON ai_tokens;

ALTER TABLE ai_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON ai_tokens FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON ai_tokens FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on user_roles" ON user_roles;
DROP POLICY IF EXISTS "Allow public read on user_roles" ON user_roles;
DROP POLICY IF EXISTS "Allow anon all on user_roles" ON user_roles;
DROP POLICY IF EXISTS "Allow authenticated all on user_roles" ON user_roles;

ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON user_roles FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON user_roles FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

DROP POLICY IF EXISTS "Allow anon read on profiles" ON profiles;
DROP POLICY IF EXISTS "Allow public read on profiles" ON profiles;
DROP POLICY IF EXISTS "Allow anon all on profiles" ON profiles;
DROP POLICY IF EXISTS "Allow authenticated all on profiles" ON profiles;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON profiles FOR SELECT USING (true);
CREATE POLICY "Enable write for authenticated users" ON profiles FOR ALL USING (auth.role() = 'authenticated' OR auth.role() = 'service_role') WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'service_role');

-- ============================================
-- Agora popular system_settings com valores padrão
-- ============================================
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

-- ============================================
-- Criar função refresh_ai_tokens
-- ============================================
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

-- Verificação
SELECT 'RLS Fixed' as status, COUNT(*) as policies_count
FROM pg_policies
WHERE schemaname = 'public';