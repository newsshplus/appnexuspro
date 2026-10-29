-- ============================================================================
-- FASE 4 / AUDITORIA DE PEDIDOS (cancelamentos recriados e pedidos do site com vendedor)
-- Só admin ou usuário aprovado pelo admin (permissão "can_audit_orders" em Admin > Usuários) enxerga/valida.
-- Autossuficiente: não depende da Fase 1 de segurança. Idempotente.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.app_can_audit(_uid UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = 'admin')
      OR EXISTS (SELECT 1 FROM public.user_menu_permissions WHERE user_id = _uid AND menu_key = 'can_audit_orders' AND allowed IS TRUE);
$$;
GRANT EXECUTE ON FUNCTION public.app_can_audit(UUID) TO authenticated, service_role;

-- Só auditor valida pedido (antes qualquer usuário logado podia).
DROP POLICY IF EXISTS "Authenticated can insert validations" ON public.sales_validations;
DROP POLICY IF EXISTS "Auditors can insert validations" ON public.sales_validations;
CREATE POLICY "Auditors can insert validations" ON public.sales_validations FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = validated_by AND public.app_can_audit(auth.uid()));

-- Cancelamentos/devoluções do período com os pedidos que o MESMO cliente fez depois (até 60 dias) e alertas.
-- Alertas: recriado | vendedor_diferente | mesmo_magento (NF manual reaproveitando o pedido do Magento cancelado) | site_com_vendedor
-- Regra de origem: só categoria Site, ou Tele Vendas puxada do Magento; Mercado Livre, Amazon e demais canais NÃO entram; vendedores HF e Horus ficam de fora.
CREATE OR REPLACE FUNCTION public.fn_auditoria_cancelamentos(p_from DATE, p_to DATE, p_vendedor TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT public.app_can_audit(auth.uid()) THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    WITH o AS (
      SELECT s.*, left(s.data_pedido::text, 10)::date AS dia,
             COALESCE(NULLIF(lower(btrim(s.customer_email)), ''),
                      NULLIF(regexp_replace(COALESCE(s.customer_phone, ''), '\D', '', 'g'), ''),
                      NULLIF(public.sales_norm(COALESCE(s.nome_cliente, s.cliente)), '')) AS ckey,
             (s.categoria_norm = 'site'
              OR (s.categoria_norm = 'tele vendas' AND btrim(COALESCE(s.requisicao_parceiro, '')) <> '')) AS origem_site
        FROM public.sales_orders s
       WHERE s.categoria_norm <> 'interna'
         AND left(s.data_pedido::text, 10)::date BETWEEN p_from AND p_to + 60
    ), ped0 AS (
      SELECT numero_pedido, min(dia) AS dia, max(status) AS status, max(status_class) AS status_class,
             max(vendedora) AS vendedor, max(cliente) AS cliente, max(ckey) AS ckey, bool_or(origem_site) AS origem_site,
             max(requisicao_parceiro) AS req, max(COALESCE(NULLIF(categoria, ''), canal)) AS canal, sum(valor_faturavel) AS valor,
             jsonb_agg(jsonb_build_object('sku', sku, 'descricao', descricao, 'qtd', quantidade, 'valor', valor_faturavel) ORDER BY sku) AS itens
        FROM o GROUP BY numero_pedido
    ), ped AS (
      -- Enriquecimento: o pedido existe no Magento? (status e produtos reais) e já foi validado por um auditor?
      SELECT p0.*,
             mo.status AS magento_status, (mo.id IS NOT NULL) AS no_magento,
             (SELECT jsonb_agg(jsonb_build_object('sku', i.sku, 'descricao', i.name, 'qtd', i.qty_ordered, 'valor', i.row_total) ORDER BY i.sku)
                FROM public.magento_order_items i WHERE i.order_id = mo.id) AS magento_itens,
             (v.numero_pedido IS NOT NULL) AS validado, COALESCE(v.validated_by_name, v.validated_by_email) AS validado_por, v.validated_at AS validado_em
        FROM ped0 p0
        LEFT JOIN LATERAL (SELECT m.id, m.status FROM public.magento_orders m
                            WHERE btrim(COALESCE(p0.req, '')) <> '' AND (m.increment_id = p0.req OR m.magento_order_id = p0.req) LIMIT 1) mo ON TRUE
        LEFT JOIN public.sales_validations v ON btrim(v.numero_pedido) = btrim(p0.numero_pedido)
    ), base AS (
      SELECT * FROM ped
       WHERE status_class IN ('cancelada', 'devolvida') AND dia BETWEEN p_from AND p_to
         AND (p_vendedor IS NULL OR vendedor = p_vendedor)
    ), subs AS (
      SELECT b.numero_pedido AS orig,
             jsonb_agg(jsonb_build_object('numero_pedido', r.numero_pedido, 'data', r.dia, 'status', r.status, 'vendedor', r.vendedor,
                       'cliente', r.cliente, 'valor', r.valor, 'canal', r.canal, 'requisicao_parceiro', r.req, 'itens', r.itens,
                       'dias_depois', (r.dia - b.dia),
                       'vendedor_diferente', public.sales_norm(r.vendedor) <> public.sales_norm(b.vendedor),
                       'mesmo_magento', btrim(COALESCE(b.req, '')) <> '' AND btrim(COALESCE(r.req, '')) = btrim(b.req),
                       'no_magento', r.no_magento, 'magento_status', r.magento_status,
                       'itens_magento', COALESCE(r.magento_itens, '[]'::jsonb),
                       'validado', r.validado, 'validado_por', r.validado_por, 'validado_em', r.validado_em) ORDER BY r.dia, r.numero_pedido) AS lista,
             bool_or(public.sales_norm(r.vendedor) <> public.sales_norm(b.vendedor)) AS dif,
             bool_or(btrim(COALESCE(b.req, '')) <> '' AND btrim(COALESCE(r.req, '')) = btrim(b.req)) AS mesmo
        FROM base b
        JOIN ped r ON r.ckey = b.ckey AND r.numero_pedido <> b.numero_pedido AND r.dia >= b.dia AND r.dia <= b.dia + 60 AND r.status_class <> 'cancelada'
       WHERE b.ckey IS NOT NULL
       GROUP BY b.numero_pedido
    )
    SELECT jsonb_agg(jsonb_build_object(
             'numero_pedido', b.numero_pedido, 'data', b.dia, 'status', b.status, 'vendedor', b.vendedor, 'cliente', b.cliente,
             'valor', b.valor, 'canal', b.canal, 'requisicao_parceiro', b.req, 'origem_site', b.origem_site, 'itens', b.itens,
             'no_magento', b.no_magento, 'magento_status', b.magento_status, 'itens_magento', COALESCE(b.magento_itens, '[]'::jsonb),
             'validado', b.validado, 'validado_por', b.validado_por, 'validado_em', b.validado_em,
             'substitutos', COALESCE(s.lista, '[]'::jsonb),
             'alertas', to_jsonb(array_remove(ARRAY[
                CASE WHEN s.lista IS NOT NULL THEN 'recriado' END,
                CASE WHEN COALESCE(s.dif, FALSE) THEN 'vendedor_diferente' END,
                CASE WHEN COALESCE(s.mesmo, FALSE) THEN 'mesmo_magento' END,
                CASE WHEN b.origem_site AND public.sales_norm(b.vendedor) NOT IN ('', 'hf', 'horus') THEN 'site_com_vendedor' END
             ], NULL))) ORDER BY b.dia DESC, b.numero_pedido)
      FROM base b LEFT JOIN subs s ON s.orig = b.numero_pedido
  ), '[]'::jsonb);
END $$;

-- Pedidos de Site (ou Tele Vendas puxada do Magento) atribuídos a vendedor que não é HF nem Horus: precisam de validação do admin.
CREATE OR REPLACE FUNCTION public.fn_alertas_pedidos_site(p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT public.app_can_audit(auth.uid()) THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    WITH o AS (
      SELECT s.*, left(s.data_pedido::text, 10)::date AS dia
        FROM public.sales_orders s
       WHERE s.categoria_norm <> 'interna'
         AND left(s.data_pedido::text, 10)::date BETWEEN p_from AND p_to
         AND public.sales_norm(s.vendedora) NOT IN ('hf', 'horus')
         AND (s.categoria_norm = 'site' AND btrim(COALESCE(s.vendedora, '')) <> ''
              OR (s.categoria_norm = 'tele vendas' AND btrim(COALESCE(s.requisicao_parceiro, '')) <> ''))
    ), ped AS (
      SELECT numero_pedido, min(dia) AS dia, max(status) AS status, max(vendedora) AS vendedor, max(cliente) AS cliente,
             max(COALESCE(NULLIF(categoria, ''), canal)) AS canal, max(requisicao_parceiro) AS req, sum(valor_faturavel) AS valor
        FROM o GROUP BY numero_pedido
    )
    SELECT jsonb_agg(jsonb_build_object('numero_pedido', p.numero_pedido, 'data', p.dia, 'status', p.status, 'vendedor', p.vendedor,
             'cliente', p.cliente, 'canal', p.canal, 'requisicao_parceiro', p.req, 'valor', p.valor,
             'validado', v.numero_pedido IS NOT NULL, 'validado_por', COALESCE(v.validated_by_name, v.validated_by_email)) ORDER BY p.dia DESC)
      FROM ped p LEFT JOIN public.sales_validations v ON btrim(v.numero_pedido) = btrim(p.numero_pedido)
  ), '[]'::jsonb);
END $$;

-- NFs emitidas em nome de vendedor para um cliente que teve pedido do SITE cancelado antes (até 60 dias).
-- Mesmo sem referência do Magento, a NF nova entra na validação do admin e mostra a NF cancelada de origem.
CREATE OR REPLACE FUNCTION public.fn_pedidos_refeitos(p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT public.app_can_audit(auth.uid()) THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    WITH o AS (
      SELECT s.*, left(s.data_pedido::text, 10)::date AS dia,
             COALESCE(NULLIF(lower(btrim(s.customer_email)), ''),
                      NULLIF(regexp_replace(COALESCE(s.customer_phone, ''), '\D', '', 'g'), ''),
                      NULLIF(public.sales_norm(COALESCE(s.nome_cliente, s.cliente)), '')) AS ckey
        FROM public.sales_orders s
       WHERE s.categoria_norm <> 'interna'
         AND left(s.data_pedido::text, 10)::date BETWEEN p_from - 60 AND p_to
    ), ped AS (
      SELECT numero_pedido, min(dia) AS dia, max(status) AS status, max(status_class) AS status_class, max(vendedora) AS vendedor,
             max(cliente) AS cliente, max(ckey) AS ckey, max(requisicao_parceiro) AS req, max(categoria_norm) AS cat,
             max(COALESCE(NULLIF(categoria, ''), canal)) AS canal, sum(valor_faturavel) AS valor
        FROM o GROUP BY numero_pedido
    )
    SELECT jsonb_agg(x.j ORDER BY x.dia DESC) FROM (
      SELECT n.dia, jsonb_build_object(
               'numero_pedido', n.numero_pedido, 'data', n.dia, 'vendedor', n.vendedor,
               'cancelados', jsonb_agg(jsonb_build_object('numero_pedido', c.numero_pedido, 'data', c.dia, 'status', c.status,
                              'vendedor', c.vendedor, 'valor', c.valor, 'canal', c.canal, 'requisicao_parceiro', c.req) ORDER BY c.dia)) AS j
        FROM ped n
        JOIN ped c ON c.ckey = n.ckey AND c.ckey IS NOT NULL AND c.numero_pedido <> n.numero_pedido
                  AND c.status_class IN ('cancelada', 'devolvida')
                  AND (c.cat = 'site' OR btrim(COALESCE(c.req, '')) <> '')
                  AND c.dia <= n.dia AND c.dia >= n.dia - 60
       WHERE n.dia BETWEEN p_from AND p_to AND n.status_class <> 'cancelada'
         AND public.sales_norm(n.vendedor) NOT IN ('', 'hf', 'horus')
       GROUP BY n.numero_pedido, n.dia, n.vendedor
    ) x
  ), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.fn_pedidos_refeitos(DATE, DATE) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_pedidos_refeitos(DATE, DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_auditoria_cancelamentos(DATE, DATE, TEXT), public.fn_alertas_pedidos_site(DATE, DATE) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_auditoria_cancelamentos(DATE, DATE, TEXT), public.fn_alertas_pedidos_site(DATE, DATE) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
