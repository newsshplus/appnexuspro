WITH ranked_sales_orders AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY regexp_replace(numero_pedido, '\.0$', '')
      ORDER BY
        CASE WHEN numero_pedido !~ '\.0$' THEN 0 ELSE 1 END,
        created_at ASC,
        id ASC
    ) AS rn
  FROM public.sales_orders
)
DELETE FROM public.sales_orders so
USING ranked_sales_orders r
WHERE so.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS sales_orders_numero_pedido_normalized_unique
ON public.sales_orders ((regexp_replace(numero_pedido, '\.0$', '')));