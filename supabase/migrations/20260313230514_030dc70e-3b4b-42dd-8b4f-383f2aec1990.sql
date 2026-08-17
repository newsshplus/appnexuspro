
-- Remove duplicates keeping the latest row per numero_pedido
DELETE FROM public.sales_orders a
USING public.sales_orders b
WHERE a.numero_pedido = b.numero_pedido
  AND a.created_at < b.created_at;

-- Now create unique index
CREATE UNIQUE INDEX sales_orders_numero_pedido_unique ON public.sales_orders (numero_pedido);
