-- Function to aggregate product sales for a specific date
CREATE OR REPLACE FUNCTION public.get_product_sales_agg(p_sku TEXT, p_date DATE)
RETURNS TABLE (sold_count INTEGER, revenue NUMERIC) AS $$
BEGIN
  RETURN QUERY
  SELECT 
    COALESCE(SUM(qty_ordered)::INTEGER, 0),
    COALESCE(SUM(row_total)::NUMERIC, 0)
  FROM magento_order_items oi
  JOIN magento_orders o ON oi.order_id = o.id
  WHERE oi.sku = p_sku AND o.order_date::DATE = p_date;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to aggregate coupon usage for a specific date
CREATE OR REPLACE FUNCTION public.get_coupon_usage_agg(p_coupon TEXT, p_date DATE)
RETURNS TABLE (uses_count INTEGER, discount_amount NUMERIC) AS $$
BEGIN
  RETURN QUERY
  SELECT 
    COALESCE(COUNT(*)::INTEGER, 0),
    COALESCE(SUM(total_amount)::NUMERIC, 0) -- Adjust logic if you want actual discount sum from Magento items
  FROM magento_orders
  WHERE coupon_code = p_coupon AND order_date::DATE = p_date;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
