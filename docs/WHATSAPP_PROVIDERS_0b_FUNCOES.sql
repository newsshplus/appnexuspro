CREATE OR REPLACE FUNCTION public.list_whatsapp_inbox_webhooks()
RETURNS TABLE (inbox_id UUID, webhook_secret TEXT) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  RETURN QUERY SELECT s.inbox_id, s.webhook_secret FROM public.whatsapp_inbox_secrets s;
END $$;
CREATE OR REPLACE FUNCTION public.set_whatsapp_inbox_key(_inbox UUID, _key TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  UPDATE public.whatsapp_inbox_secrets SET evolution_api_key = _key, updated_at = now() WHERE inbox_id = _inbox;
END $$;
CREATE OR REPLACE FUNCTION public.rotate_whatsapp_webhook_secret(_inbox UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_secret TEXT;
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  v_secret := encode(extensions.gen_random_bytes(24), 'hex');
  UPDATE public.whatsapp_inbox_secrets SET webhook_secret = v_secret, updated_at = now() WHERE inbox_id = _inbox;
  RETURN v_secret;
END $$;
REVOKE ALL ON FUNCTION public.list_whatsapp_inbox_webhooks(), public.set_whatsapp_inbox_key(UUID,TEXT), public.rotate_whatsapp_webhook_secret(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_whatsapp_inbox_webhooks(), public.set_whatsapp_inbox_key(UUID,TEXT), public.rotate_whatsapp_webhook_secret(UUID) TO authenticated;
