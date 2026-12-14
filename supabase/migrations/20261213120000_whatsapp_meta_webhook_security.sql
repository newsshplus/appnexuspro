-- Etapa 2/9: credencial de assinatura e RPC segura para webhooks Meta.
ALTER TABLE public.whatsapp_inbox_secrets
  ADD COLUMN IF NOT EXISTS meta_app_secret TEXT;

CREATE OR REPLACE FUNCTION public.set_whatsapp_meta_app_secret(
  _inbox_id UUID,
  _app_secret TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem configurar o webhook Meta';
  END IF;
  IF COALESCE(BTRIM(_app_secret), '') = '' THEN
    RAISE EXCEPTION 'Informe o App Secret da Meta';
  END IF;
  UPDATE public.whatsapp_inbox_secrets s
     SET meta_app_secret = BTRIM(_app_secret)
    FROM public.whatsapp_inboxes i
   WHERE s.inbox_id = i.id
     AND i.id = _inbox_id
     AND i.provider = 'meta_cloud_api';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caixa Meta não encontrada';
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.set_whatsapp_meta_app_secret(UUID,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_whatsapp_meta_app_secret(UUID,TEXT) TO authenticated;
