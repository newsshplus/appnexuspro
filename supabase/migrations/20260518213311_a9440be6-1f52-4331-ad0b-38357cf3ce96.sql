-- Create/Update abandoned_carts table
CREATE TABLE IF NOT EXISTS public.abandoned_carts (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    magento_quote_id TEXT UNIQUE NOT NULL,
    customer_email TEXT,
    customer_name TEXT,
    phone TEXT,
    total_value NUMERIC(15, 2),
    items_count INTEGER,
    items JSONB DEFAULT '[]'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    synced_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.abandoned_carts ENABLE ROW LEVEL SECURITY;

-- Create policies for abandoned_carts
DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'abandoned_carts' AND policyname = 'Users can view abandoned_carts') THEN
        CREATE POLICY "Users can view abandoned_carts" ON public.abandoned_carts FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'abandoned_carts' AND policyname = 'Users can insert abandoned_carts') THEN
        CREATE POLICY "Users can insert abandoned_carts" ON public.abandoned_carts FOR INSERT TO authenticated WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'abandoned_carts' AND policyname = 'Users can update abandoned_carts') THEN
        CREATE POLICY "Users can update abandoned_carts" ON public.abandoned_carts FOR UPDATE TO authenticated USING (true);
    END IF;
END $$;

-- Create follow_ups table
CREATE TABLE IF NOT EXISTS public.follow_ups (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    cart_id UUID REFERENCES public.abandoned_carts(id) ON DELETE CASCADE,
    contacted BOOLEAN DEFAULT false,
    summary TEXT,
    salesperson TEXT,
    status TEXT CHECK (status IN ('Venda fechada', 'Em negociação', 'Não fechada')),
    reason TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.follow_ups ENABLE ROW LEVEL SECURITY;

-- Create policies for follow_ups
DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'follow_ups' AND policyname = 'Users can view follow_ups') THEN
        CREATE POLICY "Users can view follow_ups" ON public.follow_ups FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'follow_ups' AND policyname = 'Users can insert follow_ups') THEN
        CREATE POLICY "Users can insert follow_ups" ON public.follow_ups FOR INSERT TO authenticated WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'follow_ups' AND policyname = 'Users can update follow_ups') THEN
        CREATE POLICY "Users can update follow_ups" ON public.follow_ups FOR UPDATE TO authenticated USING (true);
    END IF;
END $$;

-- Create function to update updated_at timestamp if not exists
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Create triggers
DROP TRIGGER IF EXISTS update_abandoned_carts_updated_at ON public.abandoned_carts;
CREATE TRIGGER update_abandoned_carts_updated_at
    BEFORE UPDATE ON public.abandoned_carts
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_follow_ups_updated_at ON public.follow_ups;
CREATE TRIGGER update_follow_ups_updated_at
    BEFORE UPDATE ON public.follow_ups
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();