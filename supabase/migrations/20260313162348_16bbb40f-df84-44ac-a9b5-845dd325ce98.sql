
ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS empresa text DEFAULT '',
  ADD COLUMN IF NOT EXISTS canal text DEFAULT '',
  ADD COLUMN IF NOT EXISTS cidade text DEFAULT '',
  ADD COLUMN IF NOT EXISTS estado text DEFAULT '',
  ADD COLUMN IF NOT EXISTS tipo_cliente text DEFAULT '',
  ADD COLUMN IF NOT EXISTS valor_frete numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_sem_frete numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS icms_uf_destino numeric DEFAULT 0;
