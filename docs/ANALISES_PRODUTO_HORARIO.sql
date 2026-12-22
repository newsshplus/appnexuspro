-- Análises: produtos que vendem juntos, sazonalidade, melhor horário e buscas sem resultado.
-- Só leitura sobre vendas e conversas. Não mexe em metas, valores nem pagamentos. Pode rodar mais de uma vez.

-- 0) Colunas que o sistema já usa ao gravar mensagens e que faltam em bancos antigos (autor da resposta e dados do anexo).
ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS media_mime TEXT,
  ADD COLUMN IF NOT EXISTS media_name TEXT,
  ADD COLUMN IF NOT EXISTS sent_by UUID;

-- 1) Produtos que saem no mesmo pedido. Devolve só contagem por SKU (sem cliente, valor ou vendedor), por isso todo
--    utilizador autenticado vê o padrão da empresa inteira. Junta Magento e planilha sem somar as duas fontes:
--    o mesmo pedido pode estar nas duas, então vale a fonte com mais pedidos do par.
CREATE OR REPLACE FUNCTION public.fn_produtos_juntos(p_from DATE, p_skus TEXT[] DEFAULT NULL, p_min INT DEFAULT 2, p_limit INT DEFAULT 200)
RETURNS TABLE (sku TEXT, nome TEXT, sku_par TEXT, nome_par TEXT, pedidos BIGINT, pedidos_sku BIGINT, pedidos_par BIGINT, total_pedidos BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH itens AS (
    SELECT 'magento'::text AS fonte, i.order_id::text AS pedido, btrim(i.sku) AS sku, max(i.name) AS nome
      FROM public.magento_order_items i JOIN public.magento_orders o ON o.id = i.order_id
     WHERE auth.uid() IS NOT NULL AND o.order_date >= p_from AND COALESCE(btrim(i.sku), '') <> ''
       AND lower(COALESCE(o.status, '')) NOT IN ('canceled', 'cancelled', 'closed', 'fraud', 'holded')
     GROUP BY 1, 2, 3
    UNION ALL
    -- Na planilha, a 2ª linha do pedido vira "123-Empresa" e a 3ª "123-Empresa~": volta ao número original.
    SELECT 'planilha', concat_ws('|', split_part(s.numero_pedido, '-', 1), left(s.data_pedido::text, 10), lower(btrim(COALESCE(s.cliente, ''))), lower(btrim(COALESCE(s.vendedora, '')))),
           btrim(s.sku), max(s.descricao)
      FROM public.sales_orders s
     WHERE auth.uid() IS NOT NULL AND s.is_faturavel AND COALESCE(btrim(s.sku), '') <> ''
       AND s.numero_pedido NOT LIKE 'SHEET-%' AND left(s.data_pedido::text, 10)::date >= p_from
     GROUP BY 1, 2, 3
  ), pedidos AS (  -- pedidos enormes (revenda) ligam tudo com tudo e não dizem nada
    SELECT fonte, pedido FROM itens GROUP BY 1, 2 HAVING count(*) <= 30
  ), base AS (
    SELECT i.* FROM itens i JOIN pedidos p USING (fonte, pedido)
  ), tot AS (
    SELECT fonte, count(DISTINCT pedido) AS n FROM base GROUP BY 1
  ), freq AS (
    SELECT fonte, sku, max(nome) AS nome, count(*) AS n FROM base GROUP BY 1, 2
  ), pares AS (
    SELECT a.fonte, a.sku, b.sku AS sku_par, count(*) AS n
      FROM base a JOIN base b ON b.fonte = a.fonte AND b.pedido = a.pedido AND b.sku <> a.sku
     WHERE CASE WHEN p_skus IS NULL THEN a.sku < b.sku ELSE a.sku = ANY (p_skus) END
     GROUP BY 1, 2, 3 HAVING count(*) >= GREATEST(p_min, 1)
  ), melhor AS (
    SELECT DISTINCT ON (p.sku, p.sku_par) p.sku, fa.nome, p.sku_par, fb.nome AS nome_par, p.n, fa.n AS na, fb.n AS nb, t.n AS total
      FROM pares p JOIN freq fa ON fa.fonte = p.fonte AND fa.sku = p.sku
      JOIN freq fb ON fb.fonte = p.fonte AND fb.sku = p.sku_par JOIN tot t ON t.fonte = p.fonte
     ORDER BY p.sku, p.sku_par, p.n DESC, p.fonte
  )
  SELECT sku, nome, sku_par, nome_par, n, na, nb, total FROM melhor ORDER BY n DESC, sku, sku_par LIMIT LEAST(GREATEST(p_limit, 1), 1000);
$$;

-- ATENÇÃO: docs/VENDAS_PRODUTO.sql substitui a função abaixo (fonte Magento). Se rodar este arquivo de novo, rode aquele em seguida.
-- 2) Unidades por produto e mês (mesma regra oficial da fn_demanda_sku). Uma linha JSON, para não esbarrar no limite de linhas da API.
CREATE OR REPLACE FUNCTION public.fn_sazonalidade_sku(p_from DATE, p_limit INT DEFAULT 800)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH m AS (
    SELECT btrim(sku) AS sku, left(data_pedido::text, 7) AS mes, sum(quantidade) AS q, max(descricao) AS nome
      FROM public.sales_orders
     WHERE is_faturavel AND COALESCE(btrim(sku), '') <> '' AND left(data_pedido::text, 10)::date >= p_from
     GROUP BY 1, 2
  ), s AS (
    SELECT sku, max(nome) AS nome, sum(q) AS total, jsonb_object_agg(mes, q) AS meses FROM m GROUP BY 1 ORDER BY 3 DESC LIMIT p_limit
  )
  SELECT jsonb_build_object(
    'geral', COALESCE((SELECT jsonb_object_agg(mes, q) FROM (SELECT mes, sum(q) AS q FROM m GROUP BY 1) g), '{}'::jsonb),
    'produtos', COALESCE((SELECT jsonb_agg(jsonb_build_object('sku', sku, 'nome', nome, 'total', total, 'meses', meses) ORDER BY total DESC) FROM s), '[]'::jsonb));
$$;

-- 3) Melhor horário: mensagens recebidas e taxa de resposta de quem foi chamado por uma pessoa (sem conversa há 6h),
--    por dia da semana e hora de Brasília. Conta apenas as caixas que o utilizador pode ler.
CREATE OR REPLACE FUNCTION public.fn_melhor_horario(p_days INT DEFAULT 90)
RETURNS TABLE (dia INT, hora INT, recebidas BIGINT, iniciadas BIGINT, respondidas BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH cx AS MATERIALIZED (
    SELECT id FROM public.whatsapp_inboxes WHERE auth.uid() IS NOT NULL AND public.app_can_read_inbox(auth.uid(), id)
  ), m AS (
    SELECT w.direction, w.sent_by, w.created_at,
           lag(w.created_at) OVER (PARTITION BY w.conversation_id ORDER BY w.created_at, w.id) AS anterior,
           min(w.created_at) FILTER (WHERE w.direction = 'in') OVER (PARTITION BY w.conversation_id ORDER BY w.created_at DESC, w.id DESC
             ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS proxima_entrada
      FROM public.whatsapp_messages w
     WHERE w.inbox_id IN (SELECT id FROM cx) AND w.created_at >= now() - make_interval(days => LEAST(GREATEST(p_days, 1), 365))
  ), t AS (
    SELECT *, created_at AT TIME ZONE 'America/Sao_Paulo' AS br,
           direction = 'out' AND sent_by IS NOT NULL AND created_at < now() - interval '4 hours'
             AND (anterior IS NULL OR created_at - anterior >= interval '6 hours') AS inicio
      FROM m
  )
  SELECT extract(dow FROM br)::int, extract(hour FROM br)::int,
         count(*) FILTER (WHERE direction = 'in'), count(*) FILTER (WHERE inicio),
         count(*) FILTER (WHERE inicio AND proxima_entrada <= created_at + interval '4 hours')
    FROM t GROUP BY 1, 2;
$$;

-- 4) O que foi procurado (robô do WhatsApp, chat do site, PDV) e não existia no catálogo. Só o termo, sem dados do cliente.
CREATE TABLE IF NOT EXISTS public.catalog_search_misses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  term TEXT NOT NULL CHECK (char_length(term) BETWEEN 2 AND 80),
  source TEXT NOT NULL CHECK (source IN ('whatsapp', 'site', 'pdv')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS catalog_search_misses_created_idx ON public.catalog_search_misses(created_at DESC);
ALTER TABLE public.catalog_search_misses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalog_search_misses FROM anon, authenticated;
GRANT SELECT, INSERT ON public.catalog_search_misses TO authenticated;
GRANT ALL ON public.catalog_search_misses TO service_role;
DROP POLICY IF EXISTS catalog_search_misses_read ON public.catalog_search_misses;
CREATE POLICY catalog_search_misses_read ON public.catalog_search_misses FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS catalog_search_misses_pdv ON public.catalog_search_misses;
CREATE POLICY catalog_search_misses_pdv ON public.catalog_search_misses FOR INSERT TO authenticated WITH CHECK (source = 'pdv');

REVOKE ALL ON FUNCTION public.fn_produtos_juntos(DATE, TEXT[], INT, INT), public.fn_sazonalidade_sku(DATE, INT), public.fn_melhor_horario(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_produtos_juntos(DATE, TEXT[], INT, INT), public.fn_sazonalidade_sku(DATE, INT), public.fn_melhor_horario(INT) TO authenticated;

NOTIFY pgrst, 'reload schema';
