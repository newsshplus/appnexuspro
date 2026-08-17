-- Update coupon aggregation function to correctly sum totals and count orders
CREATE OR REPLACE FUNCTION public.get_coupon_usage_agg(p_coupon TEXT, p_date DATE)
RETURNS TABLE (uses_count INTEGER, discount_amount NUMERIC) AS $$
BEGIN
  RETURN QUERY
  SELECT 
    COUNT(*)::INTEGER,
    COALESCE(SUM(total_amount)::NUMERIC, 0)
  FROM magento_orders
  WHERE coupon_code = p_coupon AND order_date::DATE = p_date;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Clear usage table and recalculate from current order base
DELETE FROM magento_coupons_usage;

-- Re-insert accurate aggregates based on current orders
INSERT INTO magento_coupons_usage (coupon_code, report_date, uses_count, discount_amount, last_used_at)
SELECT 
  coupon_code, 
  order_date::DATE as report_date, 
  COUNT(*), 
  SUM(total_amount),
  MAX(order_date)
FROM magento_orders
WHERE coupon_code IS NOT NULL
GROUP BY coupon_code, order_date::DATE;
