-- SAÚDE DE ENTREGA DO WHATSAPP (últimas 24h por caixa) — rode no SQL Editor do Supabase (sbnexuspro).
CREATE OR REPLACE FUNCTION public.whatsapp_delivery_health(_hours INT DEFAULT 24)
RETURNS TABLE (inbox_id UUID, enviadas BIGINT, entregues BIGINT, lidas BIGINT, falhas BIGINT, recebidas BIGINT, ultima_recebida TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.inbox_id,
         count(*) FILTER (WHERE m.direction = 'out'),
         count(*) FILTER (WHERE m.direction = 'out' AND m.status IN ('delivered','read')),
         count(*) FILTER (WHERE m.direction = 'out' AND m.status = 'read'),
         count(*) FILTER (WHERE m.direction = 'out' AND m.status = 'failed'),
         count(*) FILTER (WHERE m.direction = 'in'),
         max(m.created_at) FILTER (WHERE m.direction = 'in')
  FROM public.whatsapp_messages m
  WHERE m.created_at >= now() - make_interval(hours => GREATEST(1, LEAST(_hours, 720)))
    AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','gerente'))
  GROUP BY m.inbox_id;
$$;
REVOKE ALL ON FUNCTION public.whatsapp_delivery_health(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.whatsapp_delivery_health(INT) TO authenticated;
