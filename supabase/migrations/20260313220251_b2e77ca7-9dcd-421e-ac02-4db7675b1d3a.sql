
-- Add 'financeiro' to app_role enum
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'financeiro';

-- Seller categories (sectors)
CREATE TABLE public.seller_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
ALTER TABLE public.seller_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage seller_categories" ON public.seller_categories FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Authenticated read seller_categories" ON public.seller_categories FOR SELECT TO authenticated USING (true);

-- Seller assignments: links user to seller name + category
CREATE TABLE public.seller_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  seller_name text NOT NULL,
  category_id uuid REFERENCES public.seller_categories(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE(user_id)
);
ALTER TABLE public.seller_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage seller_assignments" ON public.seller_assignments FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Users read own assignment" ON public.seller_assignments FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));
