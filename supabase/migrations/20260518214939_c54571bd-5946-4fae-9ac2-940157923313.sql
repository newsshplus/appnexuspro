-- Add assigned_seller_id to abandoned_carts
ALTER TABLE public.abandoned_carts ADD COLUMN IF NOT EXISTS assigned_seller_id UUID REFERENCES auth.users(id);

-- Update RLS policies for abandoned_carts to support seller-based visibility
DROP POLICY IF EXISTS "Users can view abandoned_carts" ON public.abandoned_carts;
DROP POLICY IF EXISTS "Admins can view all abandoned_carts" ON public.abandoned_carts;
DROP POLICY IF EXISTS "Sellers can view assigned abandoned_carts" ON public.abandoned_carts;

CREATE POLICY "Admins can view all abandoned_carts" 
ON public.abandoned_carts 
FOR SELECT 
TO authenticated 
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() AND role = 'admin'
  )
);

CREATE POLICY "Sellers can view assigned abandoned_carts" 
ON public.abandoned_carts 
FOR SELECT 
TO authenticated 
USING (assigned_seller_id = auth.uid());

-- Allow all authenticated to insert/update for the sync process
DROP POLICY IF EXISTS "Authenticated can insert/update abandoned_carts" ON public.abandoned_carts;
CREATE POLICY "Authenticated can insert/update abandoned_carts" 
ON public.abandoned_carts 
FOR ALL 
TO authenticated 
USING (true)
WITH CHECK (true);

-- Ensure follow_ups also respects this visibility
DROP POLICY IF EXISTS "Users can view related follow_ups" ON public.follow_ups;

CREATE POLICY "Users can view related follow_ups" 
ON public.follow_ups 
FOR SELECT 
TO authenticated 
USING (
  EXISTS (
    SELECT 1 FROM public.abandoned_carts ac
    WHERE ac.id = cart_id AND (
      ac.assigned_seller_id = auth.uid() OR 
      EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin')
    )
  )
);