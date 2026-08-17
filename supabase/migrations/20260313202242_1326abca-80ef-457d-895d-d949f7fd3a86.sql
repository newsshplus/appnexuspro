
-- Remove duplicate rows, keeping only the most recent per numero_pedido
DELETE FROM public.sales_orders
WHERE id NOT IN (
  SELECT DISTINCT ON (numero_pedido) id
  FROM public.sales_orders
  ORDER BY numero_pedido, created_at DESC
);

-- Add unique constraint on numero_pedido to prevent future duplicates
ALTER TABLE public.sales_orders ADD CONSTRAINT sales_orders_numero_pedido_unique UNIQUE (numero_pedido);
