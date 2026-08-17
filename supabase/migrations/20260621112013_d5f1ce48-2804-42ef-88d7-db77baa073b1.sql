
CREATE TABLE public.seller_coupons (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  seller_name TEXT NOT NULL,
  coupon_code TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (coupon_code)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.seller_coupons TO authenticated;
GRANT ALL ON public.seller_coupons TO service_role;
ALTER TABLE public.seller_coupons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated read seller_coupons" ON public.seller_coupons
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage seller_coupons" ON public.seller_coupons
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
