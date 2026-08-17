-- Add base_cost to order items for margin calculation
ALTER TABLE public.magento_order_items ADD COLUMN IF NOT EXISTS base_cost NUMERIC DEFAULT 0;

-- Add profit to product reports
ALTER TABLE public.magento_product_reports ADD COLUMN IF NOT EXISTS profit NUMERIC DEFAULT 0;

-- Create table for competitor monitoring
CREATE TABLE IF NOT EXISTS public.magento_competitor_prices (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    sku TEXT NOT NULL,
    product_name TEXT,
    our_price NUMERIC,
    competitor_url TEXT,
    competitor_name TEXT,
    competitor_price NUMERIC,
    last_check_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.magento_competitor_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all for authenticated users" ON public.magento_competitor_prices FOR ALL USING (auth.role() = 'authenticated');

-- Inventory table to store stock levels
CREATE TABLE IF NOT EXISTS public.magento_inventory (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    sku TEXT NOT NULL UNIQUE,
    qty NUMERIC DEFAULT 0,
    is_in_stock BOOLEAN DEFAULT true,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

ALTER TABLE public.magento_inventory ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all for authenticated users" ON public.magento_inventory FOR ALL USING (auth.role() = 'authenticated');
