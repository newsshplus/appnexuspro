-- Vendas do Chatbot IA Site: datas de conciliação e visão de relatório.
ALTER TABLE public.pdv_orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
ALTER TABLE public.pdv_orders ADD COLUMN IF NOT EXISTS canceled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_pdv_orders_whatsapp_status ON public.pdv_orders (source, status, created_at DESC);
