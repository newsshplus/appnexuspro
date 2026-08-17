
REVOKE ALL ON FUNCTION public.get_coupon_usage_agg(text, date) FROM authenticated;
REVOKE ALL ON FUNCTION public.get_product_sales_agg(text, date) FROM authenticated;
REVOKE ALL ON FUNCTION public.days_in_month(integer, integer) FROM authenticated;
