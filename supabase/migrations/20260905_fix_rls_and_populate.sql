-- ============================================
-- FASE 1 + 2: FIX RLS + POPULATE ESSENTIAL TABLES
-- ============================================

-- 1. CORRIGIR RLS PARA system_settings
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated all on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow anon all on system_settings" ON system_settings;
CREATE POLICY "Allow public read on system_settings" ON system_settings FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on system_settings" ON system_settings FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on system_settings" ON system_settings FOR ALL USING (auth.role() = 'anon');

-- 2. CORRIGIR RLS PARA sales_orders
ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow authenticated all on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow anon all on sales_orders" ON sales_orders;
CREATE POLICY "Allow public read on sales_orders" ON sales_orders FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on sales_orders" ON sales_orders FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on sales_orders" ON sales_orders FOR ALL USING (auth.role() = 'anon');

-- 3. CORRIGIR RLS PARA seller_goals
ALTER TABLE seller_goals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow authenticated all on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow anon all on seller_goals" ON seller_goals;
CREATE POLICY "Allow public read on seller_goals" ON seller_goals FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on seller_goals" ON seller_goals FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on seller_goals" ON seller_goals FOR ALL USING (auth.role() = 'anon');

-- 4. CORRIGIR RLS PARA commission_rates
ALTER TABLE commission_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow authenticated all on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow anon all on commission_rates" ON commission_rates;
CREATE POLICY "Allow public read on commission_rates" ON commission_rates FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on commission_rates" ON commission_rates FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on commission_rates" ON commission_rates FOR ALL USING (auth.role() = 'anon');

-- 5. CORRIGIR RLS PARA ai_tokens
ALTER TABLE ai_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on ai_tokens" ON ai_tokens;
DROP POLICY IF EXISTS "Allow authenticated all on ai_tokens" ON ai_tokens;
DROP POLICY IF EXISTS "Allow anon all on ai_tokens" ON ai_tokens;
CREATE POLICY "Allow public read on ai_tokens" ON ai_tokens FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on ai_tokens" ON ai_tokens FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on ai_tokens" ON ai_tokens FOR ALL USING (auth.role() = 'anon');

-- 6. CORRIGIR RLS PARA user_roles
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on user_roles" ON user_roles;
DROP POLICY IF EXISTS "Allow authenticated all on user_roles" ON user_roles;
DROP POLICY IF EXISTS "Allow anon all on user_roles" ON user_roles;
CREATE POLICY "Allow public read on user_roles" ON user_roles FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on user_roles" ON user_roles FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on user_roles" ON user_roles FOR ALL USING (auth.role() = 'anon');

-- 7. CORRIGIR RLS PARA profiles
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on profiles" ON profiles;
DROP POLICY IF EXISTS "Allow authenticated all on profiles" ON profiles;
DROP POLICY IF EXISTS "Allow anon all on profiles" ON profiles;
CREATE POLICY "Allow public read on profiles" ON profiles FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on profiles" ON profiles FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on profiles" ON profiles FOR ALL USING (auth.role() = 'anon');

-- 8. CORRIGIR RLS PARA seller_assignments
ALTER TABLE seller_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on seller_assignments" ON seller_assignments;
DROP POLICY IF EXISTS "Allow authenticated all on seller_assignments" ON seller_assignments;
DROP POLICY IF EXISTS "Allow anon all on seller_assignments" ON seller_assignments;
CREATE POLICY "Allow public read on seller_assignments" ON seller_assignments FOR SELECT USING (true);
CREATE POLICY "Allow authenticated all on seller_assignments" ON seller_assignments FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Allow anon all on seller_assignments" ON seller_assignments FOR ALL USING (auth.role() = 'anon');

-- 9. POPULAR CONFIGURAÇÕES PADRÃO DO SISTEMA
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

-- 10. CRIAR FUNÇÃO refresh_ai_tokens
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

-- 11. VERIFICAR
SELECT routine_name FROM information_schema.routines WHERE routine_name = 'refresh_ai_tokens';