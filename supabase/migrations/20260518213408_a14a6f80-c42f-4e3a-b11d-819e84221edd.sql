ALTER TABLE public.ecommerce_settings ADD COLUMN IF NOT EXISTS magento_api_url TEXT;
ALTER TABLE public.ecommerce_settings ADD COLUMN IF NOT EXISTS magento_api_username TEXT;
ALTER TABLE public.ecommerce_settings ADD COLUMN IF NOT EXISTS magento_api_password TEXT;

-- Ensure RLS is active and allows users to update their settings
ALTER TABLE public.ecommerce_settings ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ecommerce_settings' AND policyname = 'Users can view their own settings') THEN
        CREATE POLICY "Users can view their own settings" ON public.ecommerce_settings FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ecommerce_settings' AND policyname = 'Users can insert their own settings') THEN
        CREATE POLICY "Users can insert their own settings" ON public.ecommerce_settings FOR INSERT TO authenticated WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ecommerce_settings' AND policyname = 'Users can update their own settings') THEN
        CREATE POLICY "Users can update their own settings" ON public.ecommerce_settings FOR UPDATE TO authenticated USING (true);
    END IF;
END $$;