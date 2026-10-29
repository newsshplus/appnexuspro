-- ============================================================================
-- FASE 3 / RELATÓRIOS PESADOS NO POSTGRES
-- Agregações e paginação no servidor: o navegador recebe dezenas/centenas de linhas, não 20 mil.
-- Todas usam as colunas oficiais de faturamento (20261102). SECURITY INVOKER: respeitam a RLS do usuário.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_sales_orders_data ON public.sales_orders (data_pedido);
CREATE INDEX IF NOT EXISTS idx_sales_orders_sku_fat ON public.sales_orders (sku, data_pedido) WHERE is_faturavel;

-- 1) Previsão do mês: faturado por vendedor e dia (≤ vendedores × 31 linhas).
CREATE OR REPLACE FUNCTION public.fn_faturamento_dia_vendedor(p_from DATE, p_to DATE)
RETURNS TABLE (vendedor TEXT, dia DATE, faturado NUMERIC)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT vendedora, left(data_pedido::text, 10)::date, sum(valor_faturavel)
    FROM public.sales_orders
   WHERE is_faturavel AND btrim(COALESCE(vendedora, '')) <> ''
     AND left(data_pedido::text, 10)::date BETWEEN p_from AND p_to
   GROUP BY 1, 2;
$$;

-- 2) Demanda por SKU (quantidade faturada no período).
CREATE OR REPLACE FUNCTION public.fn_demanda_sku(p_from DATE)
RETURNS TABLE (sku TEXT, quantidade NUMERIC, pedidos BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT btrim(sku), sum(quantidade), count(DISTINCT numero_pedido)
    FROM public.sales_orders
   WHERE is_faturavel AND COALESCE(btrim(sku), '') <> '' AND left(data_pedido::text, 10)::date >= p_from
   GROUP BY 1;
$$;

-- 3) Recompra: só clientes com 2+ dias de compra, já com as datas distintas e o total (ciclo é calculado no front).
CREATE OR REPLACE FUNCTION public.fn_clientes_recompra(p_from DATE)
RETURNS TABLE (chave TEXT, nome TEXT, telefone TEXT, vendedor TEXT, dias DATE[], total NUMERIC)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH s AS (
    SELECT lower(btrim(COALESCE(NULLIF(customer_email, ''), NULLIF(nome_cliente, ''), cliente, ''))) AS chave,
           COALESCE(nome_cliente, cliente) AS nome, customer_phone, vendedora,
           left(data_pedido::text, 10)::date AS dia, valor_faturavel, data_pedido
      FROM public.sales_orders
     WHERE is_faturavel AND left(data_pedido::text, 10)::date >= p_from
  )
  SELECT chave,
         (array_agg(nome ORDER BY data_pedido DESC))[1],
         (array_agg(customer_phone ORDER BY data_pedido DESC) FILTER (WHERE customer_phone IS NOT NULL AND customer_phone <> ''))[1],
         (array_agg(vendedora ORDER BY data_pedido DESC))[1],
         array_agg(DISTINCT dia ORDER BY dia),
         sum(valor_faturavel)
    FROM s WHERE chave <> ''
   GROUP BY chave
  HAVING count(DISTINCT dia) >= 2;
$$;

-- 4) Listagem paginada de vendas (tabelas de relatório): filtros e total no servidor.
CREATE OR REPLACE FUNCTION public.fn_vendas_paginado(
  p_from DATE, p_to DATE, p_vendedor TEXT DEFAULT NULL, p_status_class TEXT DEFAULT NULL,
  p_busca TEXT DEFAULT NULL, p_ordem TEXT DEFAULT 'data_desc', p_limit INT DEFAULT 50, p_offset INT DEFAULT 0)
RETURNS TABLE (total BIGINT, id UUID, numero_pedido TEXT, data_pedido TEXT, cliente TEXT, vendedora TEXT, categoria TEXT, canal TEXT,
               status TEXT, status_class TEXT, sku TEXT, descricao TEXT, quantidade NUMERIC, valor_sem_frete NUMERIC, valor_total NUMERIC, is_faturavel BOOLEAN)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT count(*) OVER (), o.id, o.numero_pedido, o.data_pedido::text, o.cliente, o.vendedora, o.categoria, o.canal,
         o.status, o.status_class, o.sku, o.descricao, o.quantidade::numeric, o.valor_sem_frete, o.valor_total::numeric, o.is_faturavel
    FROM public.sales_orders o
   WHERE left(o.data_pedido::text, 10)::date BETWEEN p_from AND p_to
     AND (p_vendedor IS NULL OR o.vendedora = p_vendedor)
     AND (p_status_class IS NULL OR o.status_class = p_status_class)
     AND (p_busca IS NULL OR p_busca = '' OR o.cliente ILIKE '%' || p_busca || '%' OR o.numero_pedido ILIKE '%' || p_busca || '%'
          OR o.sku ILIKE '%' || p_busca || '%' OR o.descricao ILIKE '%' || p_busca || '%')
   ORDER BY CASE WHEN p_ordem = 'valor_desc' THEN o.valor_sem_frete END DESC NULLS LAST,
            o.data_pedido DESC, o.id
   LIMIT GREATEST(1, LEAST(p_limit, 500)) OFFSET GREATEST(0, p_offset);
$$;

-- 5) Painel da War Room / Relatórios em UMA chamada (jsonb): totais por classe, vendedor, canal, dia e empresa.
CREATE OR REPLACE FUNCTION public.fn_painel_vendas(p_from DATE, p_to DATE, p_vendedor TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH b AS (
    SELECT * FROM public.sales_orders
     WHERE left(data_pedido::text, 10)::date BETWEEN p_from AND p_to AND categoria_norm <> 'interna'
       AND (p_vendedor IS NULL OR vendedora = p_vendedor)
  )
  SELECT jsonb_build_object(
    'por_status', COALESCE((SELECT jsonb_object_agg(status_class, v) FROM (SELECT status_class, sum(valor_faturavel) v FROM b GROUP BY 1) x), '{}'::jsonb),
    'pedidos_faturados', (SELECT count(DISTINCT numero_pedido) FROM b WHERE is_faturavel),
    'clientes_faturados', (SELECT count(DISTINCT cliente) FROM b WHERE is_faturavel),
    'por_vendedor', COALESCE((SELECT jsonb_agg(jsonb_build_object('vendedor', vendedora, 'faturado', f, 'pedidos', p) ORDER BY f DESC)
                      FROM (SELECT vendedora, sum(valor_faturavel) f, count(DISTINCT numero_pedido) p FROM b WHERE is_faturavel GROUP BY 1) x), '[]'::jsonb),
    'por_canal', COALESCE((SELECT jsonb_agg(jsonb_build_object('canal', c, 'faturado', f, 'pedidos', p) ORDER BY f DESC)
                      FROM (SELECT COALESCE(NULLIF(categoria, ''), NULLIF(canal, ''), '(sem canal)') c, sum(valor_faturavel) f, count(DISTINCT numero_pedido) p FROM b WHERE is_faturavel GROUP BY 1) x), '[]'::jsonb),
    'por_empresa', COALESCE((SELECT jsonb_agg(jsonb_build_object('empresa', e, 'faturado', f) ORDER BY f DESC)
                      FROM (SELECT COALESCE(NULLIF(empresa, ''), '(sem empresa)') e, sum(valor_faturavel) f FROM b WHERE is_faturavel GROUP BY 1) x), '[]'::jsonb),
    'por_dia', COALESCE((SELECT jsonb_agg(jsonb_build_object('dia', d, 'faturado', f, 'pedidos', p) ORDER BY d)
                      FROM (SELECT left(data_pedido::text, 10) d, sum(valor_faturavel) f, count(DISTINCT numero_pedido) p FROM b WHERE is_faturavel GROUP BY 1) x), '[]'::jsonb),
    'top_skus', COALESCE((SELECT jsonb_agg(jsonb_build_object('sku', sku, 'descricao', descricao, 'quantidade', q, 'faturado', f) ORDER BY f DESC)
                      FROM (SELECT sku, max(descricao) descricao, sum(quantidade) q, sum(valor_faturavel) f FROM b WHERE is_faturavel GROUP BY 1 ORDER BY 4 DESC LIMIT 20) x), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.fn_faturamento_dia_vendedor(DATE, DATE), public.fn_demanda_sku(DATE), public.fn_clientes_recompra(DATE),
  public.fn_vendas_paginado(DATE, DATE, TEXT, TEXT, TEXT, TEXT, INT, INT), public.fn_painel_vendas(DATE, DATE, TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_faturamento_dia_vendedor(DATE, DATE), public.fn_demanda_sku(DATE), public.fn_clientes_recompra(DATE),
  public.fn_vendas_paginado(DATE, DATE, TEXT, TEXT, TEXT, TEXT, INT, INT), public.fn_painel_vendas(DATE, DATE, TEXT) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
