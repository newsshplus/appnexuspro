-- Remove eventuais registros duplicados para permitir a criação da constraint
DELETE FROM sales_orders
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY numero_pedido ORDER BY id DESC) as rnum
    FROM sales_orders
    WHERE numero_pedido IS NOT NULL
  ) t
  WHERE t.rnum > 1
);

-- Garante que não existam constraints conflitantes anteriores com o mesmo nome
ALTER TABLE sales_orders
DROP CONSTRAINT IF EXISTS sales_orders_numero_pedido_key;

-- Adiciona a restrição de unicidade para habilitar o upsert (onConflict) corretamente na tabela de vendas
ALTER TABLE sales_orders
ADD CONSTRAINT sales_orders_numero_pedido_key UNIQUE (numero_pedido);
