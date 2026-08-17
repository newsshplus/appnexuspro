ALTER TABLE public.abandoned_carts 
ADD COLUMN IF NOT EXISTS is_returning BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT 'quote',
ADD COLUMN IF NOT EXISTS magento_order_id TEXT,
ADD COLUMN IF NOT EXISTS order_status TEXT;

-- Index for performance on source_type
CREATE INDEX IF NOT EXISTS idx_abandoned_carts_source_type ON public.abandoned_carts(source_type);
CREATE INDEX IF NOT EXISTS idx_abandoned_carts_order_status ON public.abandoned_carts(order_status);
