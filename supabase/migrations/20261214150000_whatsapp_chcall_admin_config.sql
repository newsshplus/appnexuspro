-- CHCall Chatwoot configuration mirrors the BeBrave reference:
-- NexusPro generates stable IDs and token; the admin copies them into CHCall.
CREATE OR REPLACE FUNCTION public.get_or_create_whatsapp_chcall_config(_inbox_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_provider TEXT;
  v_account_id TEXT;
  v_inbox_id TEXT;
  v_access_token TEXT;
  v_identifier TEXT;
  v_enabled BOOLEAN;
  v_webhook_url TEXT;
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem configurar a integração CHCall';
  END IF;

  SELECT provider INTO v_provider
  FROM public.whatsapp_inboxes
  WHERE id = _inbox_id
  FOR UPDATE;
  IF v_provider IS DISTINCT FROM 'chcall_api' THEN
    RAISE EXCEPTION 'A caixa seleccionada não utiliza o provider CHCall';
  END IF;

  SELECT chcall_account_id, chcall_inbox_id, chcall_access_token,
         chcall_inbox_identifier, chcall_enabled, chcall_webhook_url
  INTO v_account_id, v_inbox_id, v_access_token, v_identifier, v_enabled, v_webhook_url
  FROM public.whatsapp_inbox_secrets
  WHERE inbox_id = _inbox_id
  FOR UPDATE;

  IF v_account_id IS NULL OR v_inbox_id IS NULL OR v_access_token IS NULL OR v_identifier IS NULL THEN
    v_account_id := (100000 + floor(random() * 899999))::bigint::text;
    v_inbox_id := (1000000 + floor(random() * 8999999))::bigint::text;
    v_access_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_identifier := encode(extensions.gen_random_bytes(20), 'hex');
    INSERT INTO public.whatsapp_inbox_secrets (
      inbox_id, chcall_account_id, chcall_inbox_id, chcall_access_token,
      chcall_inbox_identifier, chcall_enabled, updated_at
    ) VALUES (_inbox_id, v_account_id, v_inbox_id, v_access_token, v_identifier, false, now())
    ON CONFLICT (inbox_id) DO UPDATE SET
      chcall_account_id = EXCLUDED.chcall_account_id,
      chcall_inbox_id = EXCLUDED.chcall_inbox_id,
      chcall_access_token = EXCLUDED.chcall_access_token,
      chcall_inbox_identifier = EXCLUDED.chcall_inbox_identifier,
      chcall_enabled = false,
      updated_at = now();
    v_enabled := false;
  END IF;

  RETURN jsonb_build_object(
    'account_id', v_account_id, 'inbox_id', v_inbox_id,
    'access_token', v_access_token, 'inbox_identifier', v_identifier,
    'enabled', COALESCE(v_enabled, false), 'webhook_url', v_webhook_url
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_whatsapp_chcall_webhook(
  _inbox_id UUID,
  _webhook_url TEXT,
  _enabled BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem configurar a integração CHCall';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.whatsapp_inboxes WHERE id = _inbox_id AND provider = 'chcall_api') THEN
    RAISE EXCEPTION 'A caixa seleccionada não utiliza o provider CHCall';
  END IF;
  IF _enabled AND COALESCE(BTRIM(_webhook_url), '') = '' THEN
    RAISE EXCEPTION 'Cole o webhook fornecido pelo CHCall antes de activar';
  END IF;
  UPDATE public.whatsapp_inbox_secrets
  SET chcall_webhook_url = NULLIF(BTRIM(_webhook_url), ''),
      chcall_enabled = COALESCE(_enabled, false), updated_at = now()
  WHERE inbox_id = _inbox_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gere primeiro as credenciais CHCall'; END IF;
  RETURN jsonb_build_object('ok', true, 'enabled', COALESCE(_enabled, false));
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_whatsapp_chcall_config(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_whatsapp_chcall_config(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.set_whatsapp_chcall_webhook(UUID,TEXT,BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_whatsapp_chcall_webhook(UUID,TEXT,BOOLEAN) TO authenticated;
