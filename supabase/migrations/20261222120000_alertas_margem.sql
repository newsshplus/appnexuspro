-- Alertas inteligentes, margem por produto e colunas de nota fiscal/rastreio.
-- Não mexe em metas, valores nem pagamentos. Pode rodar mais de uma vez.

-- 1) Colunas que o envio de nota fiscal ao Magento já grava e que faltam em bancos antigos.
ALTER TABLE public.magento_orders
  ADD COLUMN IF NOT EXISTS nfe_key TEXT,
  ADD COLUMN IF NOT EXISTS tracking_url TEXT;

-- 2) Novos alertas. Entram desligados: ligue os que quiser em Admin > Alertas.
ALTER TABLE public.alert_rules ALTER COLUMN state SET DEFAULT '{}'::jsonb;
INSERT INTO public.alert_rules (tipo, nome, descricao, ativo)
SELECT v.tipo, v.nome, v.descricao, false FROM (VALUES
  ('queda_vendas', 'Vendas em queda', 'Últimos 7 dias 30% ou mais abaixo da média semanal das 4 semanas anteriores, no total ou em um canal.'),
  ('integracao_parada', 'Integração parada', 'Caixa do WhatsApp desconectada ou sincronização sem rodar há mais de 24 h.'),
  ('proposta_grande', 'Proposta grande parada', 'Proposta com valor 3x acima do normal, sem pagamento há mais de 1 dia.')
) AS v(tipo, nome, descricao)
WHERE NOT EXISTS (SELECT 1 FROM public.alert_rules r WHERE r.tipo = v.tipo);

-- 3) Margem bruta por produto. Usa o custo gravado no pedido do Magento e, se faltar, o custo da última compra importada.
--    Produto sem custo fica fora da conta e aparece numa lista à parte. Só administrador recebe dados.
CREATE OR REPLACE FUNCTION public.fn_margem_produto(p_from DATE)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH ok AS MATERIALIZED (
    SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin', 'superadmin')) AS v
  ), compra AS (
    SELECT DISTINCT ON (btrim(sku)) btrim(sku) AS sku, unit_cost_total_brl AS custo
      FROM public.purchases WHERE unit_cost_total_brl > 0 AND COALESCE(btrim(sku), '') <> ''
     ORDER BY btrim(sku), purchase_date DESC
  ), i AS (
    -- Linha com valor zero é a variação dentro do produto configurável: o preço e o custo já estão na linha principal.
    SELECT btrim(oi.sku) AS sku, oi.name, oi.qty_ordered AS q,
           oi.row_total * CASE WHEN COALESCE(o.subtotal, 0) > 0 AND abs(COALESCE(o.discount_amount, 0)) < o.subtotal
                               THEN 1 - abs(COALESCE(o.discount_amount, 0)) / o.subtotal ELSE 1 END AS receita,
           COALESCE(NULLIF(oi.base_cost, 0), c.custo) AS custo_un,
           CASE WHEN COALESCE(oi.base_cost, 0) > 0 THEN 'magento' ELSE 'compra' END AS fonte
      FROM public.magento_order_items oi
      JOIN public.magento_orders o ON o.id = oi.order_id
      LEFT JOIN compra c ON c.sku = btrim(oi.sku)
     WHERE (SELECT v FROM ok) AND o.order_date >= p_from AND oi.row_total > 0 AND oi.qty_ordered > 0 AND COALESCE(btrim(oi.sku), '') <> ''
       AND lower(COALESCE(o.status, '')) NOT IN ('canceled', 'cancelled', 'closed', 'fraud', 'holded', 'pending_payment')
  ), com AS (
    SELECT sku, max(name) AS nome, sum(q) AS unidades, sum(receita) AS receita, sum(custo_un * q) AS custo,
           CASE WHEN count(DISTINCT fonte) > 1 THEN 'misto' ELSE max(fonte) END AS fonte
      FROM i WHERE custo_un > 0 GROUP BY 1
  ), sem AS (
    SELECT sku, max(name) AS nome, sum(receita) AS receita FROM i WHERE COALESCE(custo_un, 0) <= 0 GROUP BY 1 ORDER BY 3 DESC LIMIT 50
  )
  SELECT jsonb_build_object(
    'receita_total', COALESCE((SELECT sum(receita) FROM i), 0),
    'receita_com_custo', COALESCE((SELECT sum(receita) FROM com), 0),
    'produtos_sem_custo', COALESCE((SELECT jsonb_agg(to_jsonb(sem) ORDER BY receita DESC) FROM sem), '[]'::jsonb),
    'produtos', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.receita DESC) FROM (SELECT * FROM com ORDER BY receita DESC LIMIT 1000) x), '[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.fn_margem_produto(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_margem_produto(DATE) TO authenticated;

-- 4) Agenda a Central de Alertas (seg a sáb, de hora em hora, das 8h às 19h de Brasília). Até hoje ela só rodava no botão "Verificar agora".
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'pg_cron/pg_net ausentes: agende check-alert-conditions de hora em hora por outro meio.';
  ELSIF EXISTS (SELECT 1 FROM cron.job WHERE command ILIKE '%check-alert-conditions%') THEN
    RAISE NOTICE 'check-alert-conditions já está agendado: nada a fazer.';
  ELSE
    PERFORM cron.schedule('check-alert-conditions-1h', '7 11-22 * * 1-6', $c$
      SELECT net.http_post(url := current_setting('app.settings.supabase_url', true) || '/functions/v1/check-alert-conditions',
        headers := json_build_object('Content-Type','application/json','Authorization','Bearer ' || current_setting('app.settings.service_role_key', true))::jsonb,
        body := '{"source":"cron"}'::jsonb);
    $c$);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
