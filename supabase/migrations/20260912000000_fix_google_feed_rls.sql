-- Habilitar RLS na tabela (caso não esteja)
ALTER TABLE public.google_feed_products ENABLE ROW LEVEL SECURITY;

-- Remover políticas existentes genéricas para evitar duplicidade ou conflitos
DROP POLICY IF EXISTS "Permitir SELECT para usuários autenticados em google_feed_products" ON public.google_feed_products;
DROP POLICY IF EXISTS "Permitir INSERT para usuários autenticados em google_feed_products" ON public.google_feed_products;
DROP POLICY IF EXISTS "Permitir UPDATE para usuários autenticados em google_feed_products" ON public.google_feed_products;
DROP POLICY IF EXISTS "Permitir DELETE para usuários autenticados em google_feed_products" ON public.google_feed_products;

-- Criar políticas para o CRUD completo para usuários autenticados
CREATE POLICY "Permitir SELECT para usuários autenticados em google_feed_products" 
ON public.google_feed_products FOR SELECT 
TO authenticated 
USING (true);

CREATE POLICY "Permitir INSERT para usuários autenticados em google_feed_products" 
ON public.google_feed_products FOR INSERT 
TO authenticated 
WITH CHECK (true);

CREATE POLICY "Permitir UPDATE para usuários autenticados em google_feed_products" 
ON public.google_feed_products FOR UPDATE 
TO authenticated 
USING (true) 
WITH CHECK (true);

CREATE POLICY "Permitir DELETE para usuários autenticados em google_feed_products" 
ON public.google_feed_products FOR DELETE 
TO authenticated 
USING (true);
