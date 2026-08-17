
ALTER TABLE public.commission_rates 
  ADD COLUMN IF NOT EXISTS pct_start numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pct_media numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pct_top numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pct_bonus numeric NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.commission_rates.pct_start IS 'Commission % at 60% goal';
COMMENT ON COLUMN public.commission_rates.pct_media IS 'Commission % at 80% goal';
COMMENT ON COLUMN public.commission_rates.pct_top IS 'Commission % at 100% goal';
COMMENT ON COLUMN public.commission_rates.pct_bonus IS 'Commission % above 100% goal';
