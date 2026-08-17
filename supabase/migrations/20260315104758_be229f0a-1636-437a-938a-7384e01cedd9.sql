
-- Freight records table - main shipping/transport data
CREATE TABLE public.freight_records (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  numero_nf TEXT NOT NULL,
  transportadora TEXT NOT NULL DEFAULT '',
  valor_frete_cliente NUMERIC NOT NULL DEFAULT 0,
  data_emissao DATE NOT NULL DEFAULT CURRENT_DATE,
  numero_pedido TEXT NOT NULL DEFAULT '',
  numero_pedido_magento TEXT DEFAULT '',
  peso_embalagem NUMERIC DEFAULT 0,
  empresa TEXT NOT NULL DEFAULT '',
  vendedor TEXT NOT NULL DEFAULT '',
  canal TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  -- Audit fields (filled by finance)
  valor_pago_transportadora NUMERIC DEFAULT NULL,
  numero_conhecimento TEXT DEFAULT NULL,
  auditado BOOLEAN NOT NULL DEFAULT false,
  auditado_por UUID DEFAULT NULL,
  auditado_em TIMESTAMP WITH TIME ZONE DEFAULT NULL
);

-- Enable RLS
ALTER TABLE public.freight_records ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Authenticated users can read freight_records"
  ON public.freight_records FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can insert freight_records"
  ON public.freight_records FOR INSERT TO authenticated
  WITH CHECK (true);

CREATE POLICY "Admins and financeiro can update freight_records"
  ON public.freight_records FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'financeiro'))
  WITH CHECK (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'financeiro'));

CREATE POLICY "Admins can delete freight_records"
  ON public.freight_records FOR DELETE TO authenticated
  USING (has_role(auth.uid(), 'admin'));
