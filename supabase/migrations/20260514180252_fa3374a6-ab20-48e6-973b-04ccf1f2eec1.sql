-- Create timestamp trigger function
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Search Terms Table
CREATE TABLE IF NOT EXISTS public.magento_search_terms (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    term TEXT NOT NULL UNIQUE,
    results_count INTEGER DEFAULT 0,
    uses_count INTEGER DEFAULT 0,
    last_search_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Product Analytics Table (Most sold / Most viewed)
CREATE TABLE IF NOT EXISTS public.magento_product_reports (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    sku TEXT NOT NULL,
    name TEXT,
    views_count INTEGER DEFAULT 0,
    sold_count INTEGER DEFAULT 0,
    revenue NUMERIC(10, 2) DEFAULT 0,
    report_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    UNIQUE(sku, report_date)
);

-- Abandoned Carts Table
CREATE TABLE IF NOT EXISTS public.magento_abandoned_carts (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    quote_id TEXT NOT NULL UNIQUE,
    customer_name TEXT,
    customer_email TEXT,
    customer_phone TEXT,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_value NUMERIC(10, 2) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Coupons Usage Table
CREATE TABLE IF NOT EXISTS public.magento_coupons_usage (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    coupon_code TEXT NOT NULL UNIQUE,
    uses_count INTEGER DEFAULT 0,
    discount_amount NUMERIC(10, 2) DEFAULT 0,
    last_used_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.magento_search_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magento_product_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magento_abandoned_carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magento_coupons_usage ENABLE ROW LEVEL SECURITY;

-- Simple Policies
DO $$ BEGIN
    CREATE POLICY "Allow authenticated read for magento_search_terms" ON public.magento_search_terms FOR SELECT TO authenticated USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow authenticated read for magento_product_reports" ON public.magento_product_reports FOR SELECT TO authenticated USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow authenticated read for magento_abandoned_carts" ON public.magento_abandoned_carts FOR SELECT TO authenticated USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow authenticated read for magento_coupons_usage" ON public.magento_coupons_usage FOR SELECT TO authenticated USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Triggers
DROP TRIGGER IF EXISTS update_magento_search_terms_updated_at ON public.magento_search_terms;
CREATE TRIGGER update_magento_search_terms_updated_at
BEFORE UPDATE ON public.magento_search_terms
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_magento_abandoned_carts_updated_at ON public.magento_abandoned_carts;
CREATE TRIGGER update_magento_abandoned_carts_updated_at
BEFORE UPDATE ON public.magento_abandoned_carts
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
