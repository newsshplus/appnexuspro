-- Carrinho conversacional persistente do WhatsApp. A tabela é acessível apenas pelas Edge Functions
-- que usam service_role; não expõe carrinhos nem dados de clientes ao browser.
CREATE TABLE IF NOT EXISTS public.whatsapp_shopping_carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  inbox_id UUID NOT NULL REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  customer_name TEXT,
  customer_phone TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'checkout_created', 'closed')),
  checkout_order_id UUID REFERENCES public.pdv_orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_shopping_carts_org_status
  ON public.whatsapp_shopping_carts(organization_id, status, updated_at DESC);

ALTER TABLE public.whatsapp_shopping_carts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_shopping_carts FROM anon, authenticated;
GRANT ALL ON public.whatsapp_shopping_carts TO service_role;
