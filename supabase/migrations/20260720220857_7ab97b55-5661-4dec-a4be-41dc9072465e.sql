
-- 1) Add import tracking fields to products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_imported BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reference_exchange_rate NUMERIC,
  ADD COLUMN IF NOT EXISTS reference_cost_brl NUMERIC,
  ADD COLUMN IF NOT EXISTS last_priced_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_products_is_imported ON public.products(is_imported) WHERE is_imported = TRUE;

-- 2) Snapshot table for import cost recalculations
CREATE TABLE IF NOT EXISTS public.import_cost_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL,
  sku TEXT NOT NULL,
  product_name TEXT,
  reference_rate NUMERIC NOT NULL,
  current_rate NUMERIC NOT NULL,
  rate_variation_pct NUMERIC NOT NULL,
  reference_cost_brl NUMERIC NOT NULL,
  new_cost_brl NUMERIC NOT NULL,
  cost_delta_brl NUMERIC NOT NULL,
  last_sale_price_brl NUMERIC,
  old_margin_pct NUMERIC,
  new_margin_pct NUMERIC,
  margin_delta_pct NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.import_cost_snapshots TO authenticated;
GRANT ALL ON public.import_cost_snapshots TO service_role;

ALTER TABLE public.import_cost_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can view import cost snapshots"
  ON public.import_cost_snapshots FOR SELECT
  TO authenticated
  USING (true);

CREATE INDEX IF NOT EXISTS idx_import_cost_snapshots_batch ON public.import_cost_snapshots(batch_id);
CREATE INDEX IF NOT EXISTS idx_import_cost_snapshots_sku ON public.import_cost_snapshots(sku);
CREATE INDEX IF NOT EXISTS idx_import_cost_snapshots_created ON public.import_cost_snapshots(created_at DESC);

-- 3) Register new alert rule type in Central de Alertas
INSERT INTO public.alert_rules (tipo, nome, descricao, ativo, destinatario)
VALUES (
  'cambio_impacto_produtos',
  'Impacto do câmbio nos produtos importados',
  'Dispara após o monitor de câmbio detectar variação acima do threshold: recalcula o custo dos produtos marcados como importados e alerta com os SKUs mais afetados e variação média de margem. Não altera preços automaticamente.',
  TRUE,
  NULL
)
ON CONFLICT DO NOTHING;
