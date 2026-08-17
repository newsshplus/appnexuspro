-- Create Products Table
CREATE TABLE IF NOT EXISTS public.products (
    sku TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    average_cost_brl DECIMAL(15, 2) DEFAULT 0,
    last_sale_price_brl DECIMAL(15, 2) DEFAULT 0,
    stock_available INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create Purchases Table
CREATE TABLE IF NOT EXISTS public.purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_date DATE NOT NULL,
    supplier TEXT,
    sku TEXT REFERENCES public.products(sku) ON DELETE CASCADE,
    product_name TEXT,
    quantity_bought INTEGER NOT NULL,
    unit_value_usd DECIMAL(15, 2),
    total_value_usd DECIMAL(15, 2),
    taxes_usd DECIMAL(15, 2),
    total_with_taxes_usd DECIMAL(15, 2),
    exchange_rate_brl DECIMAL(15, 4),
    total_value_brl DECIMAL(15, 2),
    unit_cost_total_brl DECIMAL(15, 2),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create Sales Table
CREATE TABLE IF NOT EXISTS public.sales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_date DATE NOT NULL,
    sku TEXT REFERENCES public.products(sku) ON DELETE CASCADE,
    product_name TEXT,
    quantity_sold INTEGER NOT NULL,
    unit_price_brl DECIMAL(15, 2),
    total_price_brl DECIMAL(15, 2),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create Inventory Settings
CREATE TABLE IF NOT EXISTS public.inventory_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    default_profit_margin_pct DECIMAL(5, 2) DEFAULT 30.00,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert initial settings if not exists
INSERT INTO public.inventory_settings (default_profit_margin_pct)
SELECT 30.00 WHERE NOT EXISTS (SELECT 1 FROM public.inventory_settings);

-- Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchases TO authenticated;
GRANT ALL ON public.purchases TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales TO authenticated;
GRANT ALL ON public.sales TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_settings TO authenticated;
GRANT ALL ON public.inventory_settings TO service_role;

-- Enable RLS
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_settings ENABLE ROW LEVEL SECURITY;

-- Simple Policies (Allow authenticated users)
CREATE POLICY "Allow authenticated manage products" ON public.products FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow authenticated manage purchases" ON public.purchases FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow authenticated manage sales" ON public.sales FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow authenticated manage settings" ON public.inventory_settings FOR ALL TO authenticated USING (true);

-- Updated at Trigger Function
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_products_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
