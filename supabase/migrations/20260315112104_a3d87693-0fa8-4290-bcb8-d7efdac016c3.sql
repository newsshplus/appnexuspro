
ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS tipo_frete text DEFAULT '';
ALTER TABLE public.freight_records ADD COLUMN IF NOT EXISTS tipo_frete text DEFAULT '';
