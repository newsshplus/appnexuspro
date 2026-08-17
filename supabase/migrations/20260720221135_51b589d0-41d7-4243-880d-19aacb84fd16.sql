
ALTER TABLE public.magento_competitor_prices
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'google_shopping';

CREATE INDEX IF NOT EXISTS idx_magento_competitor_prices_source ON public.magento_competitor_prices(source);
CREATE INDEX IF NOT EXISTS idx_magento_competitor_prices_sku_source ON public.magento_competitor_prices(sku, source);
