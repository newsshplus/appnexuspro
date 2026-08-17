-- Fix valor_frete for NF 15305 in sales_orders
UPDATE public.sales_orders SET valor_frete = 259.20, tipo_frete = 'CIF' WHERE numero_pedido = '15305';

-- Fix valor_frete_cliente in freight_records for NF 15305
UPDATE public.freight_records SET valor_frete_cliente = 259.20, tipo_frete = 'CIF' WHERE numero_nf = '15305';

-- Remove duplicate freight_records (keep earliest)
DELETE FROM public.freight_records 
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY numero_nf, empresa ORDER BY created_at ASC) as rn
    FROM public.freight_records
  ) sub WHERE rn > 1
);