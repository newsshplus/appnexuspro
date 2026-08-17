-- Update search terms to support date-based reports
ALTER TABLE public.magento_search_terms ADD COLUMN IF NOT EXISTS report_date DATE DEFAULT CURRENT_DATE;
-- Remove unique constraint to allow multiple records per term on different dates
ALTER TABLE public.magento_search_terms DROP CONSTRAINT IF EXISTS magento_search_terms_term_key;
-- Add a unique constraint for term + date
ALTER TABLE public.magento_search_terms ADD CONSTRAINT magento_search_terms_term_date_key UNIQUE (term, report_date);

-- Update coupons usage to support date-based reports
ALTER TABLE public.magento_coupons_usage ADD COLUMN IF NOT EXISTS report_date DATE DEFAULT CURRENT_DATE;
-- Remove unique constraint
ALTER TABLE public.magento_coupons_usage DROP CONSTRAINT IF EXISTS magento_coupons_usage_coupon_code_key;
-- Add a unique constraint for coupon_code + date
ALTER TABLE public.magento_coupons_usage ADD CONSTRAINT magento_coupons_usage_code_date_key UNIQUE (coupon_code, report_date);
