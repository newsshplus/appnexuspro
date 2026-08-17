CREATE TABLE IF NOT EXISTS public.product_info_cache (
    ean TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    brand TEXT,
    category TEXT,
    description TEXT,
    main_materials TEXT[],
    ncm TEXT,
    technical_specs JSONB,
    image_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

ALTER TABLE public.product_info_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view product info cache" ON public.product_info_cache
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can insert product info cache" ON public.product_info_cache
    FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE TRIGGER update_product_info_cache_updated_at
    BEFORE UPDATE ON public.product_info_cache
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
