-- Primeiro, removemos duplicatas baseadas no número do pedido normalizado
-- (removendo o sufixo .0 que o Excel às vezes adiciona)
WITH ranked_sales_orders AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY regexp_replace(numero_pedido, '\.0$', '')
      ORDER BY
        CASE WHEN numero_pedido !~ '\.0$' THEN 0 ELSE 1 END,
        created_at DESC,
        id DESC
    ) AS rn
  FROM public.sales_orders
)
DELETE FROM public.sales_orders so
USING ranked_sales_orders r
WHERE so.id = r.id
  AND r.rn > 1;

-- Agora removemos o índice/constraint antigo se existir para garantir a criação do novo
DROP INDEX IF EXISTS public.sales_orders_numero_pedido_normalized_unique;
ALTER TABLE public.sales_orders DROP CONSTRAINT IF EXISTS sales_orders_numero_pedido_unique;

-- Criamos o índice único que protege contra duplicatas, inclusive as com .0
CREATE UNIQUE INDEX sales_orders_numero_pedido_normalized_unique
ON public.sales_orders ((regexp_replace(numero_pedido, '\.0$', '')));

-- Opcional: Adicionar uma constraint de check ou trigger para normalizar na entrada
-- mas o UPSERT com o índice acima já deve resolver a maioria dos casos.
