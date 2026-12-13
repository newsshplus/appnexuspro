-- Sales orders: migration compatível com bases onde a tabela já existe.
-- Não substituir estrutura nem políticas já presentes em produção.
CREATE TABLE IF NOT EXISTS public.sales_orders (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  numero_pedido text NOT NULL,
  data_pedido date NOT NULL DEFAULT CURRENT_DATE,
  vendedora text NOT NULL DEFAULT '',
  cliente text NOT NULL DEFAULT '',
  sku text NOT NULL DEFAULT '',
  descricao text NOT NULL DEFAULT '',
  quantidade integer NOT NULL DEFAULT 1,
  valor_unitario numeric NOT NULL DEFAULT 0,
  valor_total numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'Faturada',
  observacoes text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;

-- Em instalações novas, cria políticas iniciais apenas quando não existe
-- nenhuma política para a tabela. Em bases existentes, preserva integralmente
-- o conjunto de políticas já configurado (ex.: auth_all_sales_orders).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'sales_orders'
  ) THEN
    CREATE POLICY "Allow public read sales_orders"
      ON public.sales_orders FOR SELECT TO public USING (true);
    CREATE POLICY "Allow public insert sales_orders"
      ON public.sales_orders FOR INSERT TO public WITH CHECK (true);
    CREATE POLICY "Allow public update sales_orders"
      ON public.sales_orders FOR UPDATE TO public USING (true) WITH CHECK (true);
    CREATE POLICY "Allow public delete sales_orders"
      ON public.sales_orders FOR DELETE TO public USING (true);
  END IF;
END;
$$;
