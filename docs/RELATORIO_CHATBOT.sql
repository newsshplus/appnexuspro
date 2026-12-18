-- RELATÓRIO DE VENDAS DO CHATBOT — rode no SQL Editor do Supabase (sbnexuspro).
CREATE OR REPLACE FUNCTION public.chatbot_sales_report(_days INT DEFAULT 30)
RETURNS TABLE (propostas BIGINT, pagas BIGINT, aguardando BIGINT, canceladas BIGINT, valor_pago NUMERIC, valor_em_aberto NUMERIC, respostas_bot BIGINT, transferencias BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ped AS (
    SELECT status, COALESCE(total_value, 0) AS v FROM public.pdv_orders
    WHERE source = 'whatsapp' AND seller_name = 'Chatbot IA Site'
      AND created_at >= now() - make_interval(days => GREATEST(1, LEAST(_days, 365)))
  ), runs AS (
    SELECT status FROM public.whatsapp_bot_runs
    WHERE created_at >= now() - make_interval(days => GREATEST(1, LEAST(_days, 365)))
  )
  SELECT
    (SELECT count(*) FROM ped),
    (SELECT count(*) FROM ped WHERE status = 'paid'),
    (SELECT count(*) FROM ped WHERE status IN ('awaiting_payment','sent','draft')),
    (SELECT count(*) FROM ped WHERE status IN ('canceled','expired')),
    (SELECT COALESCE(sum(v), 0) FROM ped WHERE status = 'paid'),
    (SELECT COALESCE(sum(v), 0) FROM ped WHERE status IN ('awaiting_payment','sent','draft')),
    (SELECT count(*) FROM runs WHERE status = 'sent'),
    (SELECT count(*) FROM runs WHERE status = 'handoff')
  WHERE EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente','marketing'));
$$;
REVOKE ALL ON FUNCTION public.chatbot_sales_report(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chatbot_sales_report(INT) TO authenticated;
