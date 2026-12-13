-- Índices naturais necessários para importações idempotentes.
-- Não remove nem altera registos. Se já existirem com estes nomes, não faz nada.
-- Se houver duplicados numa instalação antiga, interrompe a migration para revisão
-- explícita em vez de apagar ou escolher registos automaticamente.

DO $$
BEGIN
  IF to_regclass('public.fiscal_items') IS NULL THEN
    RAISE EXCEPTION 'Tabela public.fiscal_items não existe; execute primeiro a migration de criação fiscal.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.fiscal_items
    GROUP BY sku HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Existem SKUs duplicados em public.fiscal_items. Corrija-os manualmente antes de criar o índice fiscal_items_sku_uq.';
  END IF;

  IF to_regclass('public.google_feed_products') IS NULL THEN
    RAISE EXCEPTION 'Tabela public.google_feed_products não existe; execute primeiro a migration de criação fiscal.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.google_feed_products
    GROUP BY product_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Existem product_id duplicados em public.google_feed_products. Corrija-os manualmente antes de criar o índice google_feed_products_uq.';
  END IF;

  CREATE UNIQUE INDEX IF NOT EXISTS fiscal_items_sku_uq
    ON public.fiscal_items (sku);

  CREATE UNIQUE INDEX IF NOT EXISTS google_feed_products_uq
    ON public.google_feed_products (product_id);
END
$$;
