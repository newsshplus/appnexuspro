-- Update the RPC to use discount_amount instead of total_amount
CREATE OR REPLACE FUNCTION public.get_coupon_usage_agg(p_coupon text, p_date date)
RETURNS TABLE(uses_count integer, discount_amount numeric) 
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    COUNT(*)::INTEGER,
    COALESCE(SUM(m.discount_amount)::NUMERIC, 0)
  FROM public.magento_orders m
  WHERE UPPER(m.coupon_code) = UPPER(p_coupon) 
    AND m.order_date::DATE = p_date;
END;
$$;

-- Recalculate the magento_coupons_usage table to ensure existing data is correct
DELETE FROM public.magento_coupons_usage;

INSERT INTO public.magento_coupons_usage (coupon_code, uses_count, discount_amount, report_date, last_used_at)
SELECT 
  UPPER(coupon_code) as coupon_code,
  COUNT(*) as uses_count,
  SUM(discount_amount) as discount_amount,
  order_date::DATE as report_date,
  MAX(order_date) as last_used_at
FROM public.magento_orders
WHERE coupon_code IS NOT NULL
GROUP BY UPPER(coupon_code), order_date::DATE;

-- Add index for performance (UPPER is immutable)
CREATE INDEX IF NOT EXISTS idx_magento_orders_coupon_code_upper ON public.magento_orders (UPPER(coupon_code));
