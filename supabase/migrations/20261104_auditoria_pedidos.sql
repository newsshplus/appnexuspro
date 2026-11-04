-- ============================================================================
-- FASE 4 / AUDITORIA DE PEDIDOS (cancelamentos recriados e pedidos do site com vendedor)
-- Só admin ou usuário aprovado pelo admin (permissão "can_audit_orders" em Admin > Usuários) enxerga/valida.
-- Autossuficiente: não depende da Fase 1 de segurança. Idempotente.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Plataforma REAL do pedido do Magento (pela entrega/pagamento) e dados de entrega para conferência.
-- Pedido de Mercado Livre, Amazon etc. entra no Magento por integrador; a categoria da planilha pode vir como "Site".
-- ---------------------------------------------------------------------------
ALTER TABLE public.magento_orders
  ADD COLUMN IF NOT EXISTS shipping_method TEXT, ADD COLUMN IF NOT EXISTS shipping_description TEXT,
  ADD COLUMN IF NOT EXISTS ship_name TEXT, ADD COLUMN IF NOT EXISTS ship_street TEXT, ADD COLUMN IF NOT EXISTS ship_city TEXT,
  ADD COLUMN IF NOT EXISTS ship_state TEXT, ADD COLUMN IF NOT EXISTS ship_postcode TEXT, ADD COLUMN IF NOT EXISTS ship_phone TEXT;
CREATE INDEX IF NOT EXISTS idx_magento_orders_increment ON public.magento_orders (increment_id);

CREATE OR REPLACE FUNCTION public.magento_platform(_desc TEXT, _method TEXT, _pay TEXT, _source TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN t ~ 'mercado ?livre|mercadolivre' THEN 'Mercado Livre'
    WHEN t ~ 'amazon' THEN 'Amazon'
    WHEN t ~ 'magalu|magazine' THEN 'Magazine Luiza'
    WHEN t ~ 'shopee' THEN 'Shopee'
    WHEN t ~ 'americanas|b2w' THEN 'B2W'
    WHEN t ~ 'tiktok' THEN 'TikTok Shop'
    WHEN COALESCE(NULLIF(btrim(_source), ''), 'Site') <> 'Site' THEN _source
    ELSE 'Site' END
  FROM (SELECT lower(COALESCE(_desc, '') || ' ' || COALESCE(_method, '') || ' ' || COALESCE(_pay, '') || ' ' || COALESCE(_source, '')) AS t) x;
$$;

-- Plataforma de um pedido pela referência do Magento; NULL quando o pedido não está na base.
CREATE OR REPLACE FUNCTION public.magento_order_platform(_ref TEXT)
RETURNS TEXT LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT public.magento_platform(m.shipping_description, m.shipping_method, m.payment_method, m.source_platform)
    FROM public.magento_orders m WHERE btrim(COALESCE(_ref, '')) <> '' AND (m.increment_id = btrim(_ref) OR m.magento_order_id = btrim(_ref)) LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.magento_platform(TEXT, TEXT, TEXT, TEXT), public.magento_order_platform(TEXT) TO authenticated, service_role;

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

-- Auditor pode desfazer uma validação feita por engano (antes só quem validou ou admin, via has_role).
DROP POLICY IF EXISTS "Validator or admin can delete" ON public.sales_validations;
DROP POLICY IF EXISTS "Auditors can delete validations" ON public.sales_validations;
CREATE POLICY "Auditors can delete validations" ON public.sales_validations FOR DELETE TO authenticated
  USING (public.app_can_audit(auth.uid()));
GRANT DELETE ON public.sales_validations TO authenticated;

-- Cancelamentos/devoluções do período com os pedidos que o MESMO cliente fez depois (até 60 dias) e alertas.
-- Alertas: recriado | vendedor_diferente | mesmo_magento (mesmo pedido do Magento refeito com OUTRO vendedor; com o mesmo vendedor é o fluxo normal e não alerta) | site_com_vendedor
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
             ((s.categoria_norm = 'site'
              OR (s.categoria_norm = 'tele vendas' AND btrim(COALESCE(s.requisicao_parceiro, '')) <> ''))
              AND COALESCE(public.magento_order_platform(s.requisicao_parceiro), 'Site') = 'Site') AS origem_site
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
                       'mesmo_magento', btrim(COALESCE(b.req, '')) <> '' AND btrim(COALESCE(r.req, '')) = btrim(b.req) AND public.sales_norm(r.vendedor) <> public.sales_norm(b.vendedor),
                       'no_magento', r.no_magento, 'magento_status', r.magento_status,
                       'itens_magento', COALESCE(r.magento_itens, '[]'::jsonb),
                       'validado', r.validado, 'validado_por', r.validado_por, 'validado_em', r.validado_em) ORDER BY r.dia, r.numero_pedido) AS lista,
             bool_or(public.sales_norm(r.vendedor) <> public.sales_norm(b.vendedor)) AS dif,
             bool_or(btrim(COALESCE(b.req, '')) <> '' AND btrim(COALESCE(r.req, '')) = btrim(b.req) AND public.sales_norm(r.vendedor) <> public.sales_norm(b.vendedor)) AS mesmo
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
         AND COALESCE(public.magento_order_platform(s.requisicao_parceiro), 'Site') = 'Site'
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

-- NFs de Site/Tele Vendas em nome de vendedor para um cliente que teve pedido do SITE cancelado antes (até 60 dias).
-- Cancelado e refeito na mesma plataforma sem validação (ex.: Mercado Livre) não entra: já é da plataforma existente.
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
                  -- origem cancelada em plataforma que exige validação (Site, ou Tele Vendas puxada do Magento);
                  -- Mercado Livre, Amazon e demais canais com referência do Magento NÃO contam como origem.
                  AND (c.cat = 'site' OR (c.cat = 'tele vendas' AND btrim(COALESCE(c.req, '')) <> ''))
                  AND COALESCE(public.magento_order_platform(c.req), 'Site') = 'Site'
                  AND c.dia <= n.dia AND c.dia >= n.dia - 60
       WHERE n.dia BETWEEN p_from AND p_to AND n.status_class <> 'cancelada'
         -- NF nova em plataforma sem validação (ML, Amazon…) vai direto; só Site/Tele Vendas entram na validação
         AND n.cat IN ('site', 'tele vendas')
         AND COALESCE(public.magento_order_platform(n.req), 'Site') = 'Site'
         AND public.sales_norm(n.vendedor) NOT IN ('', 'hf', 'horus')
       GROUP BY n.numero_pedido, n.dia, n.vendedor
    ) x
  ), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.fn_pedidos_refeitos(DATE, DATE) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_pedidos_refeitos(DATE, DATE) TO authenticated, service_role;

-- Ficha completa de uma NF (itens, cliente, pagamento, frete, observações, dados do pedido no Magento e validação).
CREATE OR REPLACE FUNCTION public.fn_nf_json(p_numero TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'numero_pedido', btrim(p_numero), 'data', min(left(o.data_pedido::text, 10)), 'status', max(o.status), 'status_class', max(o.status_class),
    'vendedor', max(o.vendedora), 'cliente', max(o.cliente), 'nome_cliente', max(o.nome_cliente), 'email', max(o.customer_email), 'telefone', max(o.customer_phone),
    'cidade', max(o.cidade), 'estado', max(o.estado), 'empresa', max(o.empresa), 'canal', max(o.canal), 'categoria', max(o.categoria), 'tipo_cliente', max(o.tipo_cliente),
    'forma_pagto', max(o.forma_pagto), 'payment_method', max(o.payment_method), 'transportadora', max(o.transportadora), 'tipo_frete', max(o.tipo_frete),
    'valor_sem_frete', sum(o.valor_faturavel), 'valor_frete', max(o.valor_frete), 'valor_total', sum(o.valor_total), 'desconto', max(o.discount_applied),
    'observacoes', max(o.observacoes), 'requisicao_parceiro', max(o.requisicao_parceiro), 'importado_em', min(o.created_at),
    'itens', jsonb_agg(jsonb_build_object('sku', o.sku, 'descricao', o.descricao, 'qtd', o.quantidade, 'valor_unitario', o.valor_unitario, 'valor', o.valor_faturavel) ORDER BY o.sku),
    'magento', (SELECT jsonb_build_object('increment_id', m.increment_id, 'status', m.status, 'data', m.order_date, 'cliente', m.customer_name,
                       'email', m.customer_email, 'total', m.total_amount, 'frete', m.shipping_amount, 'desconto', m.discount_amount, 'cupom', m.coupon_code,
                       'observacao_cliente', m.customer_note, 'pagamento', m.payment_method, 'plataforma', public.magento_platform(m.shipping_description, m.shipping_method, m.payment_method, m.source_platform),
                       'envio', COALESCE(m.shipping_description, m.shipping_method),
                       'entrega', jsonb_build_object('nome', m.ship_name, 'rua', m.ship_street, 'cidade', m.ship_city, 'uf', m.ship_state, 'cep', m.ship_postcode, 'telefone', m.ship_phone),
                       'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object('sku', i.sku, 'descricao', i.name, 'qtd', i.qty_ordered, 'valor', i.row_total) ORDER BY i.sku)
                                            FROM public.magento_order_items i WHERE i.order_id = m.id), '[]'::jsonb))
                  FROM public.magento_orders m
                 WHERE btrim(COALESCE(max(o.requisicao_parceiro), '')) <> '' AND (m.increment_id = max(o.requisicao_parceiro) OR m.magento_order_id = max(o.requisicao_parceiro)) LIMIT 1),
    'validacao', (SELECT jsonb_build_object('por', COALESCE(v.validated_by_name, v.validated_by_email), 'em', v.validated_at, 'obs', v.note)
                    FROM public.sales_validations v WHERE btrim(v.numero_pedido) = btrim(p_numero) LIMIT 1)
  )
  FROM public.sales_orders o WHERE btrim(o.numero_pedido) = btrim(p_numero);
$$;

-- NF + NFs canceladas/devolvidas do mesmo cliente nos 60 dias anteriores (origens) + pedidos do cliente nos 60 dias seguintes.
CREATE OR REPLACE FUNCTION public.fn_auditoria_pedido(p_numero TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE v_dia DATE; v_ckey TEXT; v_origens TEXT[]; v_depois TEXT[];
BEGIN
  IF NOT public.app_can_audit(auth.uid()) THEN RETURN NULL; END IF;
  SELECT min(left(s.data_pedido::text, 10))::date,
         max(COALESCE(NULLIF(lower(btrim(s.customer_email)), ''),
                      NULLIF(regexp_replace(COALESCE(s.customer_phone, ''), '\D', '', 'g'), ''),
                      NULLIF(public.sales_norm(COALESCE(s.nome_cliente, s.cliente)), '')))
    INTO v_dia, v_ckey FROM public.sales_orders s WHERE btrim(s.numero_pedido) = btrim(p_numero);
  IF v_dia IS NULL THEN RETURN NULL; END IF;

  WITH o AS (
    SELECT s.numero_pedido, left(s.data_pedido::text, 10)::date AS dia, s.status_class,
           COALESCE(NULLIF(lower(btrim(s.customer_email)), ''),
                    NULLIF(regexp_replace(COALESCE(s.customer_phone, ''), '\D', '', 'g'), ''),
                    NULLIF(public.sales_norm(COALESCE(s.nome_cliente, s.cliente)), '')) AS ckey
      FROM public.sales_orders s
     WHERE left(s.data_pedido::text, 10)::date BETWEEN v_dia - 60 AND v_dia + 60 AND btrim(s.numero_pedido) <> btrim(p_numero)
  ), p AS (SELECT numero_pedido, min(dia) AS dia, max(status_class) AS sc, max(ckey) AS ckey FROM o GROUP BY numero_pedido)
  SELECT array_agg(numero_pedido ORDER BY dia) FILTER (WHERE dia <= v_dia AND sc IN ('cancelada', 'devolvida')),
         array_agg(numero_pedido ORDER BY dia) FILTER (WHERE dia >= v_dia AND sc <> 'cancelada')
    INTO v_origens, v_depois
    FROM p WHERE v_ckey IS NOT NULL AND ckey = v_ckey;

  RETURN jsonb_build_object(
    'atual', public.fn_nf_json(p_numero),
    'origens', COALESCE((SELECT jsonb_agg(public.fn_nf_json(n)) FROM unnest(v_origens) n), '[]'::jsonb),
    'depois', COALESCE((SELECT jsonb_agg(public.fn_nf_json(n)) FROM unnest(v_depois) n), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.fn_nf_json(TEXT), public.fn_auditoria_pedido(TEXT) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_nf_json(TEXT), public.fn_auditoria_pedido(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_auditoria_cancelamentos(DATE, DATE, TEXT), public.fn_alertas_pedidos_site(DATE, DATE) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_auditoria_cancelamentos(DATE, DATE, TEXT), public.fn_alertas_pedidos_site(DATE, DATE) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
