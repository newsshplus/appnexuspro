-- Add transportadora column if it doesn't exist
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sales_orders' AND column_name = 'transportadora') THEN
        ALTER TABLE public.sales_orders ADD COLUMN transportadora TEXT;
    END IF;
END $$;

-- The grants are handled by standard Supabase patterns, but to be safe:
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales_orders TO authenticated;
GRANT ALL ON public.sales_orders TO service_role;
