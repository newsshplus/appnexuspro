-- ============================================================================
-- FASE 2 / REGRA ÚNICA DE FATURAMENTO NO BANCO
-- Fonte oficial para War Room, Metas, Relatórios, Relatório de Pagamento, Saúde do Negócio e IA.
--
-- REGRA OFICIAL
--   * Conta somente status "Faturada" (status vazio = Faturada).
--   * Categoria "Interna" nunca conta.
--   * Valor = valor_sem_frete (sem fallback para valor_total).
--   * Devolução = Devolvida / Dev. Integ. / Dev. Parc., contada uma vez por pedido (dedup).
--   * Venda pertence ao canal da meta se categoria OU canal (minúsculo, sem acento) == canal da meta.
-- Idempotente. Colunas geradas: não podem divergir nem ser gravadas pelo cliente.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sales_norm(_t TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(translate(COALESCE(_t, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇç',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc')));
$$;

CREATE OR REPLACE FUNCTION public.sales_status_class(_status TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN public.sales_norm(_status) IN ('', 'faturada') THEN 'faturada'
    WHEN public.sales_norm(_status) LIKE 'cancel%'      THEN 'cancelada'
    WHEN public.sales_norm(_status) IN ('devolvida', 'dev. integ.', 'dev. parc.') OR public.sales_norm(_status) LIKE 'dev%' THEN 'devolvida'
    ELSE 'outro'
  END;
$$;

ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS status_class TEXT
    GENERATED ALWAYS AS (public.sales_status_class(status)) STORED,
  ADD COLUMN IF NOT EXISTS categoria_norm TEXT
    GENERATED ALWAYS AS (public.sales_norm(categoria)) STORED,
  ADD COLUMN IF NOT EXISTS canal_norm TEXT
    GENERATED ALWAYS AS (public.sales_norm(canal)) STORED,
  ADD COLUMN IF NOT EXISTS is_faturavel BOOLEAN
    GENERATED ALWAYS AS (public.sales_status_class(status) = 'faturada' AND public.sales_norm(categoria) <> 'interna') STORED,
  ADD COLUMN IF NOT EXISTS valor_faturavel NUMERIC
    GENERATED ALWAYS AS (COALESCE(valor_sem_frete, 0)) STORED;

CREATE INDEX IF NOT EXISTS idx_sales_orders_fat ON public.sales_orders (data_pedido, vendedora) WHERE is_faturavel;
CREATE INDEX IF NOT EXISTS idx_sales_orders_status_class ON public.sales_orders (status_class, data_pedido);

-- Linhas oficialmente válidas (faturamento). Todo consumidor deve ler daqui.
CREATE OR REPLACE VIEW public.vw_vendas_validas WITH (security_invoker = true) AS
SELECT * FROM public.sales_orders WHERE is_faturavel;

-- Devoluções, uma linha por pedido (dedup por número do pedido; sem número, por cliente+valor+dia).
CREATE OR REPLACE VIEW public.vw_devolucoes WITH (security_invoker = true) AS
SELECT DISTINCT ON (
         CASE WHEN btrim(COALESCE(numero_pedido, '')) <> '' AND numero_pedido NOT LIKE 'SHEET-%'
              THEN status_class || '|' || btrim(numero_pedido)
              ELSE status_class || '|' || COALESCE(cliente, '') || '|' || COALESCE(valor_sem_frete, 0)::text || '|' || left(data_pedido::text, 10) END)
       *
FROM public.sales_orders
WHERE status_class = 'devolvida' AND categoria_norm <> 'interna'
ORDER BY CASE WHEN btrim(COALESCE(numero_pedido, '')) <> '' AND numero_pedido NOT LIKE 'SHEET-%'
              THEN status_class || '|' || btrim(numero_pedido)
              ELSE status_class || '|' || COALESCE(cliente, '') || '|' || COALESCE(valor_sem_frete, 0)::text || '|' || left(data_pedido::text, 10) END,
         id;

-- Agregado diário (base de gráficos, dashboards, IA).
CREATE OR REPLACE VIEW public.vw_faturamento_diario WITH (security_invoker = true) AS
SELECT left(data_pedido::text, 10)::date AS dia,
       vendedora,
       COALESCE(NULLIF(categoria, ''), NULLIF(canal, ''), '(sem canal)') AS canal,
       sum(valor_faturavel)                AS faturado,
       count(DISTINCT numero_pedido)       AS pedidos,
       count(*)                            AS itens
FROM public.sales_orders
WHERE is_faturavel
GROUP BY 1, 2, 3;

-- Resumo geral do período (cards, War Room, saúde do negócio).
CREATE OR REPLACE FUNCTION public.fn_faturamento_resumo(p_from DATE, p_to DATE, p_vendedor TEXT DEFAULT NULL)
RETURNS TABLE (faturado NUMERIC, pedidos BIGINT, itens BIGINT, devolvido NUMERIC, liquido NUMERIC, ticket_medio NUMERIC, sem_valor BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH f AS (
    SELECT valor_faturavel v, numero_pedido, (valor_sem_frete IS NULL OR valor_sem_frete = 0) AS zero
      FROM public.sales_orders
     WHERE is_faturavel AND left(data_pedido::text, 10)::date BETWEEN p_from AND p_to
       AND (p_vendedor IS NULL OR vendedora = p_vendedor)
  ), d AS (
    SELECT COALESCE(sum(valor_faturavel), 0) AS v FROM public.vw_devolucoes
     WHERE left(data_pedido::text, 10)::date BETWEEN p_from AND p_to
       AND (p_vendedor IS NULL OR vendedora = p_vendedor)
  )
  SELECT COALESCE(sum(f.v), 0), count(DISTINCT f.numero_pedido), count(*),
         (SELECT v FROM d),
         COALESCE(sum(f.v), 0) - (SELECT v FROM d),
         CASE WHEN count(DISTINCT f.numero_pedido) > 0 THEN COALESCE(sum(f.v), 0) / count(DISTINCT f.numero_pedido) ELSE 0 END,
         count(*) FILTER (WHERE f.zero)
    FROM f;
$$;

-- Vendedor × canal com meta (Metas, Ranking, Relatório de Pagamento).
-- Metas: únicas por vendedor+canal (maior meta); meta sem canal é ignorada quando há metas por canal;
-- faturamento sem meta correspondente aparece como "(sem meta)".
CREATE OR REPLACE FUNCTION public.fn_faturamento_vendedor_canal(p_ano INT, p_mes INT)
RETURNS TABLE (vendedor TEXT, canal TEXT, meta_valor NUMERIC, meta_semanal NUMERIC, bonus_semanal NUMERIC,
               faturado NUMERIC, devolvido NUMERIC, liquido NUMERIC, pedidos BIGINT, pct_meta NUMERIC, tem_meta BOOLEAN)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH per AS (
    SELECT make_date(p_ano, p_mes, 1) AS ini, (make_date(p_ano, p_mes, 1) + interval '1 month - 1 day')::date AS fim
  ), g0 AS (
    SELECT sg.vendedor, btrim(sg.canal) AS canal, public.sales_norm(sg.canal) AS cn,
           max(sg.meta_valor) AS meta_valor, max(sg.meta_semanal) AS meta_semanal, max(sg.bonus_semanal) AS bonus_semanal
      FROM public.seller_goals sg
     WHERE sg.ano = p_ano AND sg.mes = p_mes
     GROUP BY sg.vendedor, btrim(sg.canal), public.sales_norm(sg.canal)
  ), g AS (
    SELECT * FROM g0 x
     WHERE x.cn <> '' OR NOT EXISTS (SELECT 1 FROM g0 y WHERE y.vendedor = x.vendedor AND y.cn <> '')
  ), s AS (
    SELECT o.*, left(o.data_pedido::text, 10)::date AS dia FROM public.sales_orders o, per
     WHERE o.status_class IN ('faturada', 'devolvida') AND o.categoria_norm <> 'interna'
       AND left(o.data_pedido::text, 10)::date BETWEEN per.ini AND per.fim
  ), fat AS (
    SELECT * FROM s WHERE status_class = 'faturada' AND is_faturavel
  ), dev AS (
    SELECT * FROM public.vw_devolucoes d, per
     WHERE left(d.data_pedido::text, 10)::date BETWEEN per.ini AND per.fim
  ), matched AS (  -- faturamento ligado a uma meta (categoria OU canal)
    SELECT g.vendedor, g.canal, f.valor_faturavel AS v, f.numero_pedido AS np, f.id
      FROM g JOIN fat f ON f.vendedora = g.vendedor AND (g.cn = '' OR f.categoria_norm = g.cn OR f.canal_norm = g.cn)
  ), matched_dev AS (
    SELECT g.vendedor, g.canal, d.valor_faturavel AS v
      FROM g JOIN dev d ON d.vendedora = g.vendedor AND (g.cn = '' OR d.categoria_norm = g.cn OR d.canal_norm = g.cn)
  ), com_meta AS (
    SELECT g.vendedor, g.canal, g.meta_valor, g.meta_semanal, g.bonus_semanal,
           COALESCE((SELECT sum(m.v) FROM matched m WHERE m.vendedor = g.vendedor AND m.canal = g.canal), 0) AS faturado,
           COALESCE((SELECT sum(m.v) FROM matched_dev m WHERE m.vendedor = g.vendedor AND m.canal = g.canal), 0) AS devolvido,
           (SELECT count(DISTINCT m.np) FROM matched m WHERE m.vendedor = g.vendedor AND m.canal = g.canal) AS pedidos,
           TRUE AS tem_meta
      FROM g
  ), orfas AS (  -- faturado que nenhuma meta do vendedor cobre
    SELECT f.vendedora AS vendedor, '(sem meta)'::text AS canal, 0::numeric, 0::numeric, 0::numeric,
           sum(f.valor_faturavel) AS faturado, 0::numeric AS devolvido, count(DISTINCT f.numero_pedido) AS pedidos, FALSE AS tem_meta
      FROM fat f
     WHERE f.vendedora IS NOT NULL AND f.vendedora <> ''
       AND NOT EXISTS (SELECT 1 FROM matched m WHERE m.id = f.id)
     GROUP BY f.vendedora
  )
  SELECT u.vendedor, u.canal, u.meta_valor, u.meta_semanal, u.bonus_semanal, u.faturado, u.devolvido,
         u.faturado - u.devolvido, u.pedidos,
         CASE WHEN u.meta_valor > 0 THEN round((u.faturado / u.meta_valor) * 100, 2) ELSE NULL END,
         u.tem_meta
    FROM (SELECT * FROM com_meta UNION ALL SELECT * FROM orfas) u
   ORDER BY u.vendedor, u.canal;
$$;

-- Faturamento semanal (segunda a sábado, recortado ao mês) por vendedor+canal da meta.
CREATE OR REPLACE FUNCTION public.fn_faturamento_semanal(p_ano INT, p_mes INT)
RETURNS TABLE (vendedor TEXT, canal TEXT, semana_ini DATE, semana_fim DATE, faturado NUMERIC, meta_semanal NUMERIC, bonus_semanal NUMERIC, bateu BOOLEAN)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH ini AS (SELECT make_date(p_ano, p_mes, 1) AS d), fim AS (SELECT (make_date(p_ano, p_mes, 1) + interval '1 month - 1 day')::date AS d),
  semanas AS (
    SELECT greatest(w::date, (SELECT d FROM ini)) AS si, least((w::date + 5), (SELECT d FROM fim)) AS sf
      FROM generate_series(date_trunc('week', (SELECT d FROM ini))::date, (SELECT d FROM fim), interval '7 days') w
  ), g AS (
    SELECT vendedor, btrim(canal) AS canal, public.sales_norm(canal) AS cn,
           max(meta_semanal) AS meta_semanal, max(bonus_semanal) AS bonus_semanal
      FROM public.seller_goals WHERE ano = p_ano AND mes = p_mes GROUP BY vendedor, btrim(canal), public.sales_norm(canal)
  )
  SELECT g.vendedor, g.canal, s.si, s.sf,
         COALESCE(sum(o.valor_faturavel), 0),
         g.meta_semanal, g.bonus_semanal,
         (g.meta_semanal > 0 AND COALESCE(sum(o.valor_faturavel), 0) >= g.meta_semanal)
    FROM g CROSS JOIN semanas s
    LEFT JOIN public.sales_orders o
      ON o.is_faturavel AND o.vendedora = g.vendedor
     AND (g.cn = '' OR o.categoria_norm = g.cn OR o.canal_norm = g.cn)
     AND left(o.data_pedido::text, 10)::date BETWEEN s.si AND s.sf
   WHERE s.si <= s.sf
   GROUP BY g.vendedor, g.canal, s.si, s.sf, g.meta_semanal, g.bonus_semanal
   ORDER BY g.vendedor, g.canal, s.si;
$$;

-- Itens por vendedor+canal para o Relatório de Pagamento (mesma regra, sem recalcular no front).
CREATE OR REPLACE FUNCTION public.fn_relatorio_pagamento(p_ano INT, p_mes INT)
RETURNS TABLE (vendedor TEXT, canal TEXT, meta_valor NUMERIC, faturado NUMERIC, devolvido NUMERIC, liquido NUMERIC, pedidos BIGINT, pct_meta NUMERIC, bonus_semanas NUMERIC)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT v.vendedor, v.canal, v.meta_valor, v.faturado, v.devolvido, v.liquido, v.pedidos, v.pct_meta,
         COALESCE((SELECT sum(s.bonus_semanal) FROM public.fn_faturamento_semanal(p_ano, p_mes) s
                    WHERE s.vendedor = v.vendedor AND s.canal = v.canal AND s.bateu), 0)
    FROM public.fn_faturamento_vendedor_canal(p_ano, p_mes) v;
$$;

GRANT SELECT ON public.vw_vendas_validas, public.vw_devolucoes, public.vw_faturamento_diario TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sales_norm(TEXT), public.sales_status_class(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_faturamento_resumo(DATE, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_faturamento_vendedor_canal(INT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_faturamento_semanal(INT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_relatorio_pagamento(INT, INT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_faturamento_resumo(DATE, DATE, TEXT), public.fn_faturamento_vendedor_canal(INT, INT),
  public.fn_faturamento_semanal(INT, INT), public.fn_relatorio_pagamento(INT, INT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_faturamento_resumo(DATE, DATE, TEXT), public.fn_faturamento_vendedor_canal(INT, INT),
  public.fn_faturamento_semanal(INT, INT), public.fn_relatorio_pagamento(INT, INT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
-- ============================================================================
-- FASE 2 / ALINHAMENTO DE has_role ENTRE REPOSITÓRIO E PRODUÇÃO
-- Produção: has_role(role_name text)  (usada pelo types.ts e por políticas antigas, usa auth.uid()).
-- Repositório (migrations antigas): has_role(_user_id uuid, _role app_role).
-- Aqui as DUAS assinaturas passam a existir, ambas apoiadas em user_roles via app_has_role (sem depender do enum).
-- Idempotente; não remove nada que políticas antigas ainda referenciem.
-- ============================================================================

-- Autossuficiente: cria o helper de papéis caso a Fase 1 de segurança ainda não tenha sido aplicada (idempotente).
CREATE OR REPLACE FUNCTION public.app_has_role(_uid UUID, _role TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = _role);
$$;
GRANT EXECUTE ON FUNCTION public.app_has_role(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_role(role_name TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_has_role(auth.uid(), role_name);
$$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_has_role(_user_id, _role);
$$;

-- Só cria a variante com o enum se o tipo existir (migrations antigas); mantém compatibilidade com chamadas tipadas.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typname = 'app_role') THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
      RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
      $b$ SELECT public.app_has_role(_user_id, _role::text); $b$ $f$;
  END IF;
END $$;

GRANT EXECUTE ON FUNCTION public.has_role(TEXT)       TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(UUID, TEXT) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.has_role(TEXT), public.has_role(UUID, TEXT) FROM anon;
NOTIFY pgrst, 'reload schema';
