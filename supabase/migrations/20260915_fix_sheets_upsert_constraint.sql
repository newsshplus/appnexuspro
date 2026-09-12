-- Migration para corrigir falha de restrição UNIQUE no upsert da planilha do Google Sheets
-- Isso previne o erro "there is no unique or exclusion constraint matching the ON CONFLICT specification"

-- 1. Removemos possíveis duplicatas exatas de numero_pedido em sales_orders para que a constraint possa ser criada sem erro
DELETE FROM public.sales_orders
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY numero_pedido ORDER BY updated_at DESC, created_at DESC) as row_num
    FROM public.sales_orders
    WHERE numero_pedido IS NOT NULL
  ) t WHERE t.row_num > 1
);

-- 2. Garantimos que a constraint exista para a cláusula ON CONFLICT do upsert
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'sales_orders_numero_pedido_key'
    ) THEN
        ALTER TABLE public.sales_orders ADD CONSTRAINT sales_orders_numero_pedido_key UNIQUE (numero_pedido);
    END IF;
END
$$;
