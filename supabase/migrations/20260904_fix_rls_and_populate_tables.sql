-- ============================================
-- FIX RLS POLICIES + POPULATE ESSENTIAL TABLES
-- ============================================

-- 1. FIX: Permitir acesso anônimo a system_settings (necessário para config do sistema)
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if any
DROP POLICY IF EXISTS "Allow public read on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated insert on system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated update on system_settings" ON system_settings;

-- Create permissive policies
CREATE POLICY "Allow public read on system_settings"
  ON system_settings FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on system_settings"
  ON system_settings FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on system_settings"
  ON system_settings FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on system_settings"
  ON system_settings FOR ALL
  USING (auth.role() = 'anon');

-- 2. FIX: Permitir acesso a sales_orders
ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on sales_orders" ON sales_orders;
DROP POLICY IF EXISTS "Allow service role all on sales_orders" ON sales_orders;

CREATE POLICY "Allow public read on sales_orders"
  ON sales_orders FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on sales_orders"
  ON sales_orders FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on sales_orders"
  ON sales_orders FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on sales_orders"
  ON sales_orders FOR ALL
  USING (auth.role() = 'anon');

-- 3. FIX: Permitir acesso a seller_goals
ALTER TABLE seller_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on seller_goals" ON seller_goals;
DROP POLICY IF EXISTS "Allow service role all on seller_goals" ON seller_goals;

CREATE POLICY "Allow public read on seller_goals"
  ON seller_goals FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on seller_goals"
  ON seller_goals FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on seller_goals"
  ON seller_goals FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on seller_goals"
  ON seller_goals FOR ALL
  USING (auth.role() = 'anon');

-- 4. FIX: Permitir acesso a commission_rates
ALTER TABLE commission_rates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on commission_rates" ON commission_rates;
DROP POLICY IF EXISTS "Allow service role all on commission_rates" ON commission_rates;

CREATE POLICY "Allow public read on commission_rates"
  ON commission_rates FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on commission_rates"
  ON commission_rates FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on commission_rates"
  ON commission_rates FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on commission_rates"
  ON commission_rates FOR ALL
  USING (auth.role() = 'anon');

-- 5. FIX: Permitir acesso a ai_tokens
ALTER TABLE ai_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on ai_tokens" ON ai_tokens;
DROP POLICY IF EXISTS "Allow service role all on ai_tokens" ON ai_tokens;

CREATE POLICY "Allow public read on ai_tokens"
  ON ai_tokens FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on ai_tokens"
  ON ai_tokens FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on ai_tokens"
  ON ai_tokens FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on ai_tokens"
  ON ai_tokens FOR ALL
  USING (auth.role() = 'anon');

-- 6. FIX: Permitir acesso a user_roles
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on user_roles" ON user_roles;
DROP POLICY IF EXISTS "Allow service role all on user_roles" ON user_roles;

CREATE POLICY "Allow public read on user_roles"
  ON user_roles FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on user_roles"
  ON user_roles FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on user_roles"
  ON user_roles FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on user_roles"
  ON user_roles FOR ALL
  USING (auth.role() = 'anon');

-- 7. FIX: Permitir acesso a profiles
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on profiles" ON profiles;
DROP POLICY IF EXISTS "Allow service role all on profiles" ON profiles;

CREATE POLICY "Allow public read on profiles"
  ON profiles FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on profiles"
  ON profiles FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on profiles"
  ON profiles FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on profiles"
  ON profiles FOR ALL
  USING (auth.role() = 'anon');

-- 8. FIX: Permitir acesso a seller_assignments
ALTER TABLE seller_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on seller_assignments" ON seller_assignments;
DROP POLICY IF EXISTS "Allow service role all on seller_assignments" ON seller_assignments;

CREATE POLICY "Allow public read on seller_assignments"
  ON seller_assignments FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on seller_assignments"
  ON seller_assignments FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on seller_assignments"
  ON seller_assignments FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on seller_assignments"
  ON seller_assignments FOR ALL
  USING (auth.role() = 'anon');

-- 9. FIX: Permitir acesso a seller_categories
ALTER TABLE seller_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on seller_categories" ON seller_categories;
DROP POLICY IF EXISTS "Allow service role all on seller_categories" ON seller_categories;

CREATE POLICY "Allow public read on seller_categories"
  ON seller_categories FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on seller_categories"
  ON seller_categories FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on seller_categories"
  ON seller_categories FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on seller_categories"
  ON seller_categories FOR ALL
  USING (auth.role() = 'anon');

-- 10. FIX: Permitir acesso a freight_records
ALTER TABLE freight_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on freight_records" ON freight_records;
DROP POLICY IF EXISTS "Allow service role all on freight_records" ON freight_records;

CREATE POLICY "Allow public read on freight_records"
  ON freight_records FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on freight_records"
  ON freight_records FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on freight_records"
  ON freight_records FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on freight_records"
  ON freight_records FOR ALL
  USING (auth.role() = 'anon');

-- 11. FIX: Permitir acesso a magento_orders
ALTER TABLE magento_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on magento_orders" ON magento_orders;
DROP POLICY IF EXISTS "Allow service role all on magento_orders" ON magento_orders;

CREATE POLICY "Allow public read on magento_orders"
  ON magento_orders FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on magento_orders"
  ON magento_orders FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on magento_orders"
  ON magento_orders FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on magento_orders"
  ON magento_orders FOR ALL
  USING (auth.role() = 'anon');

-- 12. FIX: Permitir acesso a magento_inventory
ALTER TABLE magento_inventory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on magento_inventory" ON magento_inventory;
DROP POLICY IF EXISTS "Allow service role all on magento_inventory" ON magento_inventory;

CREATE POLICY "Allow public read on magento_inventory"
  ON magento_inventory FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on magento_inventory"
  ON magento_inventory FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on magento_inventory"
  ON magento_inventory FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on magento_inventory"
  ON magento_inventory FOR ALL
  USING (auth.role() = 'anon');

-- 13. FIX: Permitir acesso a magento_competitor_prices
ALTER TABLE magento_competitor_prices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on magento_competitor_prices" ON magento_competitor_prices;
DROP POLICY IF EXISTS "Allow service role all on magento_competitor_prices" ON magento_competitor_prices;

CREATE POLICY "Allow public read on magento_competitor_prices"
  ON magento_competitor_prices FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on magento_competitor_prices"
  ON magento_competitor_prices FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on magento_competitor_prices"
  ON magento_competitor_prices FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on magento_competitor_prices"
  ON magento_competitor_prices FOR ALL
  USING (auth.role() = 'anon');

-- 14. FIX: Permitir acesso a magento_abandoned_carts
ALTER TABLE magento_abandoned_carts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on magento_abandoned_carts" ON magento_abandoned_carts;
DROP POLICY IF EXISTS "Allow service role all on magento_abandoned_carts" ON magento_abandoned_carts;

CREATE POLICY "Allow public read on magento_abandoned_carts"
  ON magento_abandoned_carts FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on magento_abandoned_carts"
  ON magento_abandoned_carts FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on magento_abandoned_carts"
  ON magento_abandoned_carts FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on magento_abandoned_carts"
  ON magento_abandoned_carts FOR ALL
  USING (auth.role() = 'anon');

-- 15. FIX: Permitir acesso a abandoned_carts
ALTER TABLE abandoned_carts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on abandoned_carts" ON abandoned_carts;
DROP POLICY IF EXISTS "Allow service role all on abandoned_carts" ON abandoned_carts;

CREATE POLICY "Allow public read on abandoned_carts"
  ON abandoned_carts FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on abandoned_carts"
  ON abandoned_carts FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on abandoned_carts"
  ON abandoned_carts FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on abandoned_carts"
  ON abandoned_carts FOR ALL
  USING (auth.role() = 'anon');

-- 16. FIX: Permitir acesso a google_feed_products
ALTER TABLE google_feed_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on google_feed_products" ON google_feed_products;
DROP POLICY IF EXISTS "Allow service role all on google_feed_products" ON google_feed_products;

CREATE POLICY "Allow public read on google_feed_products"
  ON google_feed_products FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on google_feed_products"
  ON google_feed_products FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on google_feed_products"
  ON google_feed_products FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on google_feed_products"
  ON google_feed_products FOR ALL
  USING (auth.role() = 'anon');

-- 17. FIX: Permitir acesso a products
ALTER TABLE products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on products" ON products;
DROP POLICY IF EXISTS "Allow service role all on products" ON products;

CREATE POLICY "Allow public read on products"
  ON products FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on products"
  ON products FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on products"
  ON products FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on products"
  ON products FOR ALL
  USING (auth.role() = 'anon');

-- 18. FIX: Permitir acesso a activity_logs
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on activity_logs" ON activity_logs;
DROP POLICY IF EXISTS "Allow service role all on activity_logs" ON activity_logs;

CREATE POLICY "Allow public read on activity_logs"
  ON activity_logs FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on activity_logs"
  ON activity_logs FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on activity_logs"
  ON activity_logs FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on activity_logs"
  ON activity_logs FOR ALL
  USING (auth.role() = 'anon');

-- 19. FIX: Permitir acesso a notifications
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on notifications" ON notifications;
DROP POLICY IF EXISTS "Allow service role all on notifications" ON notifications;

CREATE POLICY "Allow public read on notifications"
  ON notifications FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on notifications"
  ON notifications FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on notifications"
  ON notifications FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on notifications"
  ON notifications FOR ALL
  USING (auth.role() = 'anon');

-- 20. FIX: Permitir acesso a notification_reads
ALTER TABLE notification_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on notification_reads" ON notification_reads;
DROP POLICY IF EXISTS "Allow service role all on notification_reads" ON notification_reads;

CREATE POLICY "Allow public read on notification_reads"
  ON notification_reads FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on notification_reads"
  ON notification_reads FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on notification_reads"
  ON notification_reads FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on notification_reads"
  ON notification_reads FOR ALL
  USING (auth.role() = 'anon');

-- 21. FIX: Permitir acesso a notification_targets
ALTER TABLE notification_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on notification_targets" ON notification_targets;
DROP POLICY IF EXISTS "Allow service role all on notification_targets" ON notification_targets;

CREATE POLICY "Allow public read on notification_targets"
  ON notification_targets FOR SELECT
  USING (true);

CREATE POLICY "Allow service role all on notification_targets"
  ON notification_targets FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "Allow authenticated all on notification_targets"
  ON notification_targets FOR ALL
  USING (auth.role() = 'authenticated');

CREATE POLICY "Allow anon all on notification_targets"
  ON notification_targets FOR ALL
  USING (auth.role() = 'anon');

-- ============================================
-- POPULATE ESSENTIAL TABLES
-- ============================================

-- 22. Inserir configurações padrão do sistema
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

-- 23. Criar categorias de vendedor padrão
INSERT INTO seller_categories (name) VALUES
  ('Tele Vendas'),
  ('Amazon HF'),
  ('Magazine Luiza HORUS'),
  ('Mercado Livre HORUS'),
  ('Interna')
ON CONFLICT (name) DO NOTHING;

-- 24. Inserir token de IA padrão para o primeiro admin
-- (será vinculado quando o primeiro usuário fizer login)
-- Não inserimos aqui porque precisamos do user_id real

-- 25. Criar função SQL para refresh_ai_tokens (caso não exista)
CREATE OR REPLACE FUNCTION refresh_ai_tokens(p_user_id UUID)
RETURNS void AS $$
BEGIN
  -- Verificar se já existe registro para este usuário neste mês
  IF NOT EXISTS (
    SELECT 1 FROM ai_tokens
    WHERE user_id = p_user_id
    AND month = EXTRACT(MONTH FROM CURRENT_DATE)
    AND year = EXTRACT(YEAR FROM CURRENT_DATE)
  ) THEN
    -- Criar novo registro para o mês atual
    INSERT INTO ai_tokens (user_id, month, year, tokens_remaining, analyses_per_day)
    VALUES (p_user_id, EXTRACT(MONTH FROM CURRENT_DATE), EXTRACT(YEAR FROM CURRENT_DATE), 10, 5);
  END IF;
END;
$$ LANGUAGE plpgsql;

-- 26. Verificar se a função foi criada
SELECT routine_name, routine_type
FROM information_schema.routines
WHERE routine_name = 'refresh_ai_tokens'
AND routine_schema = 'public';

-- ============================================
-- VERIFY RLS POLICIES
-- ============================================

-- Listar todas as políticas RLS criadas
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;
