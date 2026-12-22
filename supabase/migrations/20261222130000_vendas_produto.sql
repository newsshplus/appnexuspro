-- Vendas por produto: fonte única para Curva ABC, demanda, sazonalidade, giro de compras, recompra e relatórios de produto.
-- Hoje lê os pedidos do Magento. Quando a planilha de notas por produto existir, um administrador troca a fonte na tela da Curva ABC.
-- Faturamento, metas e pagamentos continuam nas notas e não são tocados. Pode rodar mais de uma vez.

ALTER TABLE public.magento_orders ADD COLUMN IF NOT EXISTS ship_phone TEXT, ADD COLUMN IF NOT EXISTS customer_phone TEXT;
CREATE INDEX IF NOT EXISTS idx_magento_order_items_order ON public.magento_order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_magento_orders_date ON public.magento_orders (order_date);

-- 1) Qual fonte está valendo: 'magento' (padrão) ou 'notas'.
CREATE OR REPLACE FUNCTION public.fn_fonte_vendas_produto()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.system_settings WHERE key = 'fonte_vendas_produto' AND value::text ILIKE '%notas%') THEN 'notas' ELSE 'magento' END;
$$;

-- 2) Troca da fonte: só administrador, e só deixa ir para as notas se elas já tiverem produto.
CREATE OR REPLACE FUNCTION public.fn_definir_fonte_vendas_produto(p_fonte TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin', 'superadmin')) THEN
    RAISE EXCEPTION 'Só um administrador pode trocar a fonte.';
  END IF;
  IF p_fonte IS NULL OR p_fonte NOT IN ('magento', 'notas') THEN RAISE EXCEPTION 'Fonte inválida.'; END IF;
  IF p_fonte = 'notas' AND (SELECT count(DISTINCT btrim(s.sku)) FROM public.sales_orders s
       JOIN public.magento_inventory i ON btrim(i.sku) = btrim(s.sku) WHERE s.is_faturavel) < 20 THEN
    RAISE EXCEPTION 'As notas importadas ainda não trazem produtos do catálogo. Importe a planilha de vendas por produto antes de trocar.';
  END IF;
  UPDATE public.system_settings SET value = p_fonte, updated_at = now() WHERE key = 'fonte_vendas_produto';
  IF NOT FOUND THEN INSERT INTO public.system_settings (key, value) VALUES ('fonte_vendas_produto', p_fonte); END IF;
  RETURN p_fonte;
END $$;

-- 3) Uma linha por produto vendido. Respeita as permissões de quem consulta (vendedor vê só o que já podia ver).
DROP VIEW IF EXISTS public.vw_vendas_produto;
CREATE VIEW public.vw_vendas_produto WITH (security_invoker = true) AS
  SELECT 'm-' || i.id::text AS id, 'magento'::text AS fonte, o.increment_id::text AS numero_pedido,
         (o.order_date AT TIME ZONE 'America/Sao_Paulo')::date AS data_pedido,
         btrim(i.sku)::text AS sku, i.name::text AS descricao, i.qty_ordered::numeric AS quantidade,
         v.valor AS valor_total, v.valor AS valor_sem_frete, v.valor AS valor_faturavel,
         true AS is_faturavel, 'Faturada'::text AS status, 'faturada'::text AS status_class, 'Magento'::text AS categoria,
         o.customer_name::text AS cliente, lower(btrim(o.customer_email))::text AS customer_email,
         COALESCE(NULLIF(o.customer_phone, ''), o.ship_phone)::text AS customer_phone
    FROM public.magento_order_items i
    JOIN public.magento_orders o ON o.id = i.order_id
    CROSS JOIN LATERAL (SELECT round((i.row_total * CASE WHEN COALESCE(o.subtotal, 0) > 0 AND abs(COALESCE(o.discount_amount, 0)) < o.subtotal
                                 THEN 1 - abs(COALESCE(o.discount_amount, 0)) / o.subtotal ELSE 1 END)::numeric, 2) AS valor) v
   WHERE (SELECT public.fn_fonte_vendas_produto()) = 'magento'
     -- Valor zero é a variação dentro do produto configurável, que repete o SKU: contar as duas dobraria a venda.
     AND i.row_total > 0 AND i.qty_ordered > 0 AND COALESCE(btrim(i.sku), '') <> ''
     AND lower(COALESCE(o.status, '')) NOT IN ('canceled', 'cancelled', 'closed', 'fraud', 'holded', 'pending_payment')
  UNION ALL
  SELECT 'n-' || s.id::text, 'notas', s.numero_pedido::text, left(s.data_pedido::text, 10)::date,
         btrim(s.sku)::text, s.descricao::text, s.quantidade::numeric,
         s.valor_total::numeric, s.valor_sem_frete::numeric, s.valor_faturavel::numeric,
         true, 'Faturada', 'faturada', s.categoria::text,
         COALESCE(NULLIF(s.nome_cliente, ''), s.cliente)::text, lower(btrim(s.customer_email))::text, s.customer_phone::text
    FROM public.sales_orders s
   WHERE (SELECT public.fn_fonte_vendas_produto()) = 'notas' AND s.is_faturavel AND COALESCE(btrim(s.sku), '') <> '';

-- 4) Demanda por SKU (Curva ABC e Demanda x estoque) e sazonalidade passam a ler a fonte única.
CREATE OR REPLACE FUNCTION public.fn_demanda_sku(p_from DATE)
RETURNS TABLE (sku TEXT, quantidade NUMERIC, pedidos BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT v.sku, sum(v.quantidade), count(DISTINCT v.numero_pedido)
    FROM public.vw_vendas_produto v WHERE v.data_pedido >= p_from GROUP BY 1;
$$;

CREATE OR REPLACE FUNCTION public.fn_sazonalidade_sku(p_from DATE, p_limit INT DEFAULT 800)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH m AS (
    SELECT v.sku, to_char(v.data_pedido, 'YYYY-MM') AS mes, sum(v.quantidade) AS q, max(v.descricao) AS nome
      FROM public.vw_vendas_produto v WHERE v.data_pedido >= p_from GROUP BY 1, 2
  ), s AS (
    SELECT sku, max(nome) AS nome, sum(q) AS total, jsonb_object_agg(mes, q) AS meses FROM m GROUP BY 1 ORDER BY 3 DESC LIMIT p_limit
  )
  SELECT jsonb_build_object(
    'geral', COALESCE((SELECT jsonb_object_agg(mes, q) FROM (SELECT mes, sum(q) AS q FROM m GROUP BY 1) g), '{}'::jsonb),
    'produtos', COALESCE((SELECT jsonb_agg(jsonb_build_object('sku', sku, 'nome', nome, 'total', total, 'meses', meses) ORDER BY total DESC) FROM s), '[]'::jsonb));
$$;

REVOKE ALL ON public.vw_vendas_produto FROM PUBLIC, anon;
GRANT SELECT ON public.vw_vendas_produto TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_fonte_vendas_produto(), public.fn_definir_fonte_vendas_produto(TEXT), public.fn_demanda_sku(DATE), public.fn_sazonalidade_sku(DATE, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_fonte_vendas_produto(), public.fn_definir_fonte_vendas_produto(TEXT), public.fn_demanda_sku(DATE), public.fn_sazonalidade_sku(DATE, INT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
