ALTER TABLE public.google_feed_products 
ADD COLUMN IF NOT EXISTS sale_price_effective_date_start timestamptz DEFAULT NULL,
ADD COLUMN IF NOT EXISTS sale_price_effective_date_end timestamptz DEFAULT NULL;