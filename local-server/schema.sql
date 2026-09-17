-- NexusPro Local Schema
-- Auto-generated from Supabase types

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- ENUMS
-- ============================================================
DO $$ BEGIN
  CREATE TYPE app_role AS ENUM ('admin', 'user', 'financeiro');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================
-- TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  email TEXT,
  full_name TEXT
);

CREATE TABLE IF NOT EXISTS user_roles (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  role app_role DEFAULT 'user',
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_menu_permissions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  allowed BOOLEAN DEFAULT true,
  menu_key TEXT NOT NULL,
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller_categories (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller_assignments (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  category_id UUID,
  created_at TIMESTAMPTZ DEFAULT now(),
  seller_name TEXT NOT NULL,
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller_coupons (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  coupon_code TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  seller_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seller_goals (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  ano INTEGER NOT NULL,
  bonus_semanal NUMERIC DEFAULT 0,
  canal TEXT DEFAULT 'geral',
  created_at TIMESTAMPTZ DEFAULT now(),
  mes INTEGER NOT NULL,
  meta_semanal NUMERIC DEFAULT 0,
  meta_valor NUMERIC DEFAULT 0,
  vendedor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collective_goals (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  ano INTEGER NOT NULL,
  canal TEXT DEFAULT 'geral',
  created_at TIMESTAMPTZ DEFAULT now(),
  membros TEXT[] DEFAULT '{}',
  mes INTEGER NOT NULL,
  meta_valor NUMERIC DEFAULT 0,
  nome TEXT NOT NULL,
  tier_bonus NUMERIC DEFAULT 0,
  tier_media NUMERIC DEFAULT 0,
  tier_mode TEXT DEFAULT 'media',
  tier_start NUMERIC DEFAULT 0,
  tier_top NUMERIC DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS commission_rates (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  canal TEXT DEFAULT 'geral',
  created_at TIMESTAMPTZ DEFAULT now(),
  pct_bonus NUMERIC DEFAULT 0,
  pct_media NUMERIC DEFAULT 0,
  pct_start NUMERIC DEFAULT 0,
  pct_top NUMERIC DEFAULT 0,
  percentual NUMERIC DEFAULT 0,
  thr_bonus NUMERIC DEFAULT 0,
  thr_media NUMERIC DEFAULT 0,
  thr_mode TEXT DEFAULT 'media',
  thr_start NUMERIC DEFAULT 0,
  thr_top NUMERIC DEFAULT 0,
  tier_mode TEXT DEFAULT 'media',
  vendedor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales_orders (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  canal TEXT,
  categoria TEXT,
  cidade TEXT,
  cliente TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  data_pedido TEXT DEFAULT '',
  descricao TEXT DEFAULT '',
  empresa TEXT,
  estado TEXT,
  forma_pagto TEXT,
  icms_uf_destino NUMERIC,
  matriz_filial TEXT,
  nome_cliente TEXT,
  numero_pedido TEXT NOT NULL,
  observacoes TEXT,
  quantidade NUMERIC DEFAULT 0,
  requisicao_parceiro TEXT,
  sku TEXT DEFAULT '',
  status TEXT DEFAULT 'pendente',
  tipo_cliente TEXT,
  tipo_frete TEXT,
  transportadora TEXT,
  valor_frete NUMERIC DEFAULT 0,
  valor_sem_frete NUMERIC DEFAULT 0,
  valor_total NUMERIC DEFAULT 0,
  valor_unitario NUMERIC DEFAULT 0,
  vendedora TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sales_validations (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  note TEXT,
  numero_pedido TEXT NOT NULL,
  validated_at TIMESTAMPTZ DEFAULT now(),
  validated_by TEXT NOT NULL,
  validated_by_email TEXT,
  validated_by_name TEXT
);

CREATE TABLE IF NOT EXISTS sales (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  product_name TEXT,
  quantity_sold INTEGER NOT NULL,
  sale_date TEXT NOT NULL,
  sku TEXT,
  total_price_brl NUMERIC,
  unit_price_brl NUMERIC
);

CREATE TABLE IF NOT EXISTS products (
  sku TEXT PRIMARY KEY,
  average_cost_brl NUMERIC,
  created_at TIMESTAMPTZ DEFAULT now(),
  is_imported BOOLEAN DEFAULT false,
  last_priced_at TIMESTAMPTZ,
  last_sale_price_brl NUMERIC,
  name TEXT NOT NULL,
  reference_cost_brl NUMERIC,
  reference_exchange_rate NUMERIC,
  stock_available INTEGER DEFAULT 0,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS purchases (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  exchange_rate_brl NUMERIC,
  product_name TEXT,
  purchase_date TEXT NOT NULL,
  quantity_bought INTEGER NOT NULL,
  sku TEXT,
  supplier TEXT,
  taxes_usd NUMERIC,
  total_value_brl NUMERIC,
  total_value_usd NUMERIC,
  total_with_taxes_usd NUMERIC,
  unit_cost_total_brl NUMERIC,
  unit_value_usd NUMERIC
);

CREATE TABLE IF NOT EXISTS abandoned_carts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  assigned_seller_id TEXT,
  customer_email TEXT,
  customer_name TEXT,
  is_returning BOOLEAN DEFAULT false,
  items JSONB,
  items_count INTEGER,
  magento_customer_id TEXT,
  magento_order_id TEXT,
  magento_quote_id TEXT NOT NULL,
  order_status TEXT,
  phone TEXT,
  source_type TEXT,
  synced_at TIMESTAMPTZ,
  total_value NUMERIC,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS follow_ups (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  cart_id TEXT,
  contacted BOOLEAN DEFAULT false,
  reason TEXT,
  salesperson TEXT,
  status TEXT,
  summary TEXT,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  action TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  details TEXT,
  page TEXT,
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_tokens (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  analyses_per_day INTEGER DEFAULT 10,
  created_at TIMESTAMPTZ DEFAULT now(),
  month INTEGER DEFAULT EXTRACT(MONTH FROM now()),
  tokens_remaining INTEGER DEFAULT 100,
  updated_at TIMESTAMPTZ DEFAULT now(),
  user_id TEXT NOT NULL,
  year INTEGER DEFAULT EXTRACT(YEAR FROM now())
);

CREATE TABLE IF NOT EXISTS ai_model_registry (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  category TEXT,
  context_window INTEGER,
  display_name TEXT,
  is_active BOOLEAN DEFAULT true,
  is_free BOOLEAN DEFAULT false,
  last_verified_at TIMESTAMPTZ,
  model_id TEXT NOT NULL,
  provider TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_rules (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  ativo BOOLEAN DEFAULT true,
  configurado_por TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  descricao TEXT,
  destinatario TEXT,
  last_run_at TIMESTAMPTZ,
  nome TEXT NOT NULL,
  state JSONB DEFAULT '{}',
  tipo TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS credit_analyses (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  ai_analysis TEXT,
  capital_social NUMERIC,
  company_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  created_by TEXT NOT NULL,
  document_number TEXT NOT NULL,
  document_type TEXT NOT NULL,
  reclame_aqui_nota NUMERIC,
  reclame_aqui_total NUMERIC,
  score NUMERIC,
  situacao_cadastral TEXT,
  snapshot JSONB DEFAULT '{}',
  updated_at TIMESTAMPTZ DEFAULT now(),
  verdict TEXT DEFAULT 'pendente'
);

CREATE TABLE IF NOT EXISTS credit_scores (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  ai_analysis TEXT,
  attachments JSONB,
  cnpj_data JSONB,
  company_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  document_number TEXT NOT NULL,
  document_type TEXT DEFAULT 'cnpj',
  entry_percentage NUMERIC,
  installments INTEGER,
  payment_method TEXT,
  requested_amount NUMERIC,
  risk_level TEXT,
  score NUMERIC,
  updated_at TIMESTAMPTZ DEFAULT now(),
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_links (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  icon TEXT,
  label TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce_ai_forecasts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  accuracy_metric NUMERIC,
  estimated_out_of_stock_date TEXT,
  last_analysis_at TIMESTAMPTZ,
  lead_time_days INTEGER,
  predicted_demand_next_30d INTEGER,
  replenishment_suggestion INTEGER,
  sku TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce_integrations (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  access_token TEXT,
  consumer_key TEXT,
  consumer_secret TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  is_active BOOLEAN DEFAULT false,
  last_sync_at TIMESTAMPTZ,
  lovable_store_id TEXT,
  platform TEXT NOT NULL,
  store_url TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now(),
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce_settings (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  forecast_days INTEGER DEFAULT 30,
  magento_api_password TEXT,
  magento_api_url TEXT,
  magento_api_username TEXT,
  magento_store_view_id INTEGER,
  stock_critical_threshold INTEGER DEFAULT 5,
  update_interval_minutes INTEGER DEFAULT 60,
  updated_at TIMESTAMPTZ,
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce_sync_logs (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  details JSONB,
  integration_id TEXT NOT NULL,
  message TEXT,
  products_synced INTEGER DEFAULT 0,
  products_updated INTEGER DEFAULT 0,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fiscal_items (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  descricao TEXT DEFAULT '',
  ipi_percent NUMERIC,
  ncm TEXT,
  sku TEXT NOT NULL,
  valor_lancar NUMERIC,
  valor_prazo NUMERIC,
  valor_promo_prazo NUMERIC,
  valor_promo_vista NUMERIC,
  valor_vista NUMERIC
);

CREATE TABLE IF NOT EXISTS freight_records (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  auditado BOOLEAN DEFAULT false,
  auditado_em TIMESTAMPTZ,
  auditado_por TEXT,
  canal TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  data_emissao TEXT DEFAULT '',
  empresa TEXT DEFAULT '',
  numero_conhecimento TEXT,
  numero_nf TEXT NOT NULL,
  numero_pedido TEXT DEFAULT '',
  numero_pedido_magento TEXT,
  peso_embalagem NUMERIC,
  tipo_frete TEXT,
  transportadora TEXT DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT now(),
  valor_cotacao NUMERIC,
  valor_frete_cliente NUMERIC DEFAULT 0,
  valor_pago_transportadora NUMERIC,
  vendedor TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS freight_edit_logs (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  field_name TEXT NOT NULL,
  freight_record_id TEXT NOT NULL,
  new_value TEXT,
  old_value TEXT,
  user_email TEXT DEFAULT '',
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS google_feed_products (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  availability TEXT,
  brand TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  description TEXT,
  gtin TEXT,
  image_link TEXT,
  link TEXT,
  price NUMERIC,
  product_id TEXT NOT NULL,
  product_type TEXT,
  sale_price NUMERIC,
  sale_price_effective_date_end TEXT,
  sale_price_effective_date_start TEXT,
  title TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS import_cost_snapshots (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  batch_id TEXT NOT NULL,
  cost_delta_brl NUMERIC NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  current_rate NUMERIC NOT NULL,
  last_sale_price_brl NUMERIC,
  margin_delta_pct NUMERIC,
  new_cost_brl NUMERIC NOT NULL,
  new_margin_pct NUMERIC,
  old_margin_pct NUMERIC,
  product_name TEXT,
  rate_variation_pct NUMERIC NOT NULL,
  reference_cost_brl NUMERIC NOT NULL,
  reference_rate NUMERIC NOT NULL,
  sku TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_settings (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  default_profit_margin_pct NUMERIC DEFAULT 50,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS magento_abandoned_carts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  checkout_step TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  customer_email TEXT,
  customer_name TEXT,
  customer_phone TEXT,
  items JSONB DEFAULT '[]',
  quote_id TEXT NOT NULL,
  recovered_at TIMESTAMPTZ,
  recovered_value NUMERIC,
  recovery_email_sent_at TIMESTAMPTZ,
  recovery_status TEXT,
  total_value NUMERIC,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS magento_competitor_prices (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  competitor_name TEXT,
  competitor_price NUMERIC,
  competitor_url TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  last_check_at TIMESTAMPTZ,
  our_price NUMERIC,
  product_name TEXT,
  sku TEXT NOT NULL,
  source TEXT DEFAULT '',
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS magento_coupons_usage (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  coupon_code TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  discount_amount NUMERIC,
  last_used_at TIMESTAMPTZ,
  report_date TEXT,
  uses_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS magento_inventory (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  is_in_stock BOOLEAN DEFAULT true,
  product_name TEXT,
  qty INTEGER DEFAULT 0,
  sku TEXT NOT NULL,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS magento_inventory_logs (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  recorded_at TIMESTAMPTZ DEFAULT now(),
  sku TEXT NOT NULL,
  stock_qty INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS magento_order_items (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  base_cost NUMERIC,
  created_at TIMESTAMPTZ DEFAULT now(),
  magento_item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  order_id TEXT,
  price NUMERIC NOT NULL,
  qty_ordered INTEGER NOT NULL,
  row_total NUMERIC NOT NULL,
  sku TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS magento_orders (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  canal TEXT,
  coupon_code TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  customer_email TEXT,
  customer_id TEXT,
  customer_name TEXT,
  customer_note TEXT,
  discount_amount NUMERIC,
  increment_id TEXT NOT NULL,
  magento_order_id TEXT NOT NULL,
  order_date TEXT NOT NULL,
  payment_method TEXT,
  shipping_amount NUMERIC,
  source_platform TEXT,
  status TEXT DEFAULT 'pending',
  subtotal NUMERIC,
  tax_amount NUMERIC,
  total_amount NUMERIC NOT NULL,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS magento_product_reports (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  name TEXT,
  profit NUMERIC,
  report_date TEXT NOT NULL,
  revenue NUMERIC,
  sku TEXT NOT NULL,
  sold_count INTEGER DEFAULT 0,
  views_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS magento_search_terms (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  last_search_at TIMESTAMPTZ,
  report_date TEXT,
  results_count INTEGER DEFAULT 0,
  term TEXT NOT NULL,
  updated_at TIMESTAMPTZ,
  uses_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ncm_directory (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  ano_ato TEXT,
  codigo TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  data_fim TEXT,
  data_inicio TEXT,
  descricao TEXT DEFAULT '',
  numero_ato TEXT,
  tipo_ato TEXT
);

CREATE TABLE IF NOT EXISTS notification_reads (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  notification_id TEXT NOT NULL,
  read_at TIMESTAMPTZ DEFAULT now(),
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_targets (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  notification_id TEXT NOT NULL,
  user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  message TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  target_type TEXT DEFAULT 'all',
  title TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_info_cache (
  ean TEXT PRIMARY KEY,
  brand TEXT,
  category TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  description TEXT,
  image_url TEXT,
  main_materials TEXT[],
  name TEXT NOT NULL,
  ncm TEXT,
  technical_specs JSONB,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS reclame_aqui_complaints (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  company_name TEXT,
  company_query TEXT NOT NULL,
  company_slug TEXT,
  complaints JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  fetched_at TIMESTAMPTZ DEFAULT now(),
  raw_meta JSONB,
  source TEXT NOT NULL,
  stats JSONB,
  year INTEGER
);

CREATE TABLE IF NOT EXISTS tipi_change_log (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  descricao TEXT,
  detected_at TIMESTAMPTZ DEFAULT now(),
  ex TEXT,
  ncm TEXT NOT NULL,
  new_aliquota TEXT NOT NULL,
  old_aliquota TEXT
);

CREATE TABLE IF NOT EXISTS tipi_ncm (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  aliquota TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  descricao TEXT DEFAULT '',
  ex TEXT,
  ncm TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  updated_at TIMESTAMPTZ DEFAULT now(),
  value TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS transportadoras_catalog (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  nome TEXT NOT NULL
);

-- WhatsApp tables (not in types.ts but used in code)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT,
  raw_user_meta_data JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp_inboxes (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  name TEXT NOT NULL,
  phone_number TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  inbox_id UUID,
  contact_name TEXT,
  contact_phone TEXT,
  last_message TEXT,
  last_message_at TIMESTAMPTZ,
  status TEXT DEFAULT 'open',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp_inbox_permissions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  inbox_id UUID NOT NULL,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  conversation_id UUID,
  content TEXT,
  sender TEXT DEFAULT 'agent',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- RPC FUNCTIONS
-- ============================================================

DROP FUNCTION IF EXISTS days_in_month(INTEGER, INTEGER);
CREATE FUNCTION days_in_month(p_month INTEGER, p_year INTEGER)
RETURNS INTEGER AS $$
BEGIN
  RETURN EXTRACT(DAY FROM (MAKE_DATE(p_year, p_month, 1) + INTERVAL '1 month - 1 day'));
END;
$$ LANGUAGE plpgsql IMMUTABLE;

DROP FUNCTION IF EXISTS has_role(app_role, TEXT);
CREATE FUNCTION has_role(_role app_role, _user_id TEXT)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = _role);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

DROP FUNCTION IF EXISTS get_coupon_usage_agg(TEXT, TEXT);
CREATE FUNCTION get_coupon_usage_agg(p_coupon TEXT, p_date TEXT)
RETURNS TABLE(discount_amount NUMERIC, uses_count INTEGER) AS $$
BEGIN
  RETURN QUERY
  SELECT COALESCE(SUM(mcu.discount_amount), 0)::NUMERIC, COALESCE(COUNT(*), 0)::INTEGER
  FROM magento_coupons_usage mcu
  WHERE mcu.coupon_code = p_coupon
    AND mcu.report_date = p_date;
END;
$$ LANGUAGE plpgsql STABLE;

DROP FUNCTION IF EXISTS get_product_sales_agg(TEXT, TEXT);
CREATE FUNCTION get_product_sales_agg(p_date TEXT, p_sku TEXT)
RETURNS TABLE(revenue NUMERIC, sold_count INTEGER) AS $$
BEGIN
  RETURN QUERY
  SELECT COALESCE(SUM(mpr.revenue), 0)::NUMERIC, COALESCE(SUM(mpr.sold_count), 0)::INTEGER
  FROM magento_product_reports mpr
  WHERE mpr.sku = p_sku
    AND mpr.report_date = p_date;
END;
$$ LANGUAGE plpgsql STABLE;

DROP FUNCTION IF EXISTS refresh_ai_tokens(TEXT);
CREATE FUNCTION refresh_ai_tokens(p_user_id TEXT)
RETURNS VOID AS $$
BEGIN
  INSERT INTO ai_tokens (user_id, tokens_remaining, analyses_per_day, month, year)
  VALUES (p_user_id, 100, 10, EXTRACT(MONTH FROM now())::INTEGER, EXTRACT(YEAR FROM now())::INTEGER)
  ON CONFLICT (user_id, month, year) DO UPDATE
  SET tokens_remaining = 100, updated_at = now();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Unique constraint for ai_tokens upsert
DO $$ BEGIN
  ALTER TABLE ai_tokens ADD CONSTRAINT ai_tokens_user_month_year_unique UNIQUE (user_id, month, year);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Seed default admin user
INSERT INTO profiles (id, email, full_name) VALUES ('00000000-0000-0000-0000-000000000001', 'admin@nexus.com', 'Admin Local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO profiles (id, email, full_name) VALUES ('00000000-0000-0000-0000-000000000002', 'nivaldo@nexus.com', 'Nivaldo')
ON CONFLICT (id) DO NOTHING;

INSERT INTO user_roles (user_id, role) VALUES ('00000000-0000-0000-0000-000000000001', 'admin')
ON CONFLICT DO NOTHING;

INSERT INTO user_roles (user_id, role) VALUES ('00000000-0000-0000-0000-000000000002', 'admin')
ON CONFLICT DO NOTHING;

-- Local auth credentials (password stored as bcrypt-like hash)
-- Default password: admin123
CREATE TABLE IF NOT EXISTS local_auth_users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO local_auth_users (id, email, password_hash, full_name)
VALUES ('00000000-0000-0000-0000-000000000001', 'admin@nexus.com', 'admin123', 'Admin Local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO local_auth_users (id, email, password_hash, full_name)
VALUES ('00000000-0000-0000-0000-000000000002', 'nivaldo@nexus.com', 'admin123', 'Nivaldo')
ON CONFLICT (id) DO NOTHING;
