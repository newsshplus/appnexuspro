-- Cobrança de orçamento em escada (2ª cobrança) e motivo de perda das propostas.
ALTER TABLE public.pdv_quote_chases ADD COLUMN IF NOT EXISTS step INT NOT NULL DEFAULT 1;
ALTER TABLE public.pdv_quote_chases DROP CONSTRAINT IF EXISTS pdv_quote_chases_order_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS pdv_quote_chases_order_step_uq ON public.pdv_quote_chases(order_id, step);
ALTER TABLE public.pdv_orders ADD COLUMN IF NOT EXISTS lost_reason TEXT;
ALTER TABLE public.pdv_orders ADD COLUMN IF NOT EXISTS lost_at TIMESTAMPTZ;
NOTIFY pgrst, 'reload schema';
