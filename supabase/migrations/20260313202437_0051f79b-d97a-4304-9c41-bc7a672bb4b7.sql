
-- Drop the too-restrictive unique constraint
ALTER TABLE public.sales_orders DROP CONSTRAINT IF EXISTS sales_orders_numero_pedido_unique;
