ALTER TABLE public.magento_abandoned_carts 
ADD COLUMN IF NOT EXISTS checkout_step TEXT DEFAULT 'cart',
ADD COLUMN IF NOT EXISTS recovery_status TEXT DEFAULT 'none',
ADD COLUMN IF NOT EXISTS recovery_email_sent_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN IF NOT EXISTS recovered_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN IF NOT EXISTS recovered_value NUMERIC(10, 2);

-- Create an index for faster filtering on checkout steps and status
CREATE INDEX IF NOT EXISTS idx_magento_abandoned_carts_step ON public.magento_abandoned_carts(checkout_step);
CREATE INDEX IF NOT EXISTS idx_magento_abandoned_carts_status ON public.magento_abandoned_carts(recovery_status);
