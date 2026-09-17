-- Limpeza de duplicatas e criação de restrições UNIQUE para garantir o funcionamento correto dos upserts (ON CONFLICT)

-- 1. Tabela: sales_orders (ON CONFLICT: numero_pedido)
DELETE FROM public.sales_orders
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY numero_pedido ORDER BY created_at DESC) as row_num
    FROM public.sales_orders
  ) t WHERE t.row_num > 1
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'sales_orders_numero_pedido_key'
    ) THEN
        ALTER TABLE public.sales_orders ADD CONSTRAINT sales_orders_numero_pedido_key UNIQUE (numero_pedido);
    END IF;
END
$$;

-- 2. Tabela: magento_orders (ON CONFLICT: magento_order_id e increment_id)
DELETE FROM public.magento_orders
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY magento_order_id ORDER BY created_at DESC) as row_num
    FROM public.magento_orders
  ) t WHERE t.row_num > 1
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'magento_orders_magento_order_id_key'
    ) THEN
        ALTER TABLE public.magento_orders ADD CONSTRAINT magento_orders_magento_order_id_key UNIQUE (magento_order_id);
    END IF;
END
$$;

DELETE FROM public.magento_orders
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY increment_id ORDER BY created_at DESC) as row_num
    FROM public.magento_orders
  ) t WHERE t.row_num > 1
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'magento_orders_increment_id_key'
    ) THEN
        ALTER TABLE public.magento_orders ADD CONSTRAINT magento_orders_increment_id_key UNIQUE (increment_id);
    END IF;
END
$$;

-- 3. Tabela: products (ON CONFLICT: sku)
DELETE FROM public.products
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY sku ORDER BY created_at DESC) as row_num
    FROM public.products
  ) t WHERE t.row_num > 1
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'products_sku_key'
    ) THEN
        ALTER TABLE public.products ADD CONSTRAINT products_sku_key UNIQUE (sku);
    END IF;
END
$$;

-- 4. Tabela: magento_inventory (ON CONFLICT: sku)
DELETE FROM public.magento_inventory
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY sku ORDER BY updated_at DESC) as row_num
    FROM public.magento_inventory
  ) t WHERE t.row_num > 1
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'magento_inventory_sku_key'
    ) THEN
        ALTER TABLE public.magento_inventory ADD CONSTRAINT magento_inventory_sku_key UNIQUE (sku);
    END IF;
END
$$;
