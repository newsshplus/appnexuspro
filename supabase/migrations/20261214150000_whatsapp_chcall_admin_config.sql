-- CHCall Chatwoot credentials are managed through an admin-only RPC.
CREATE OR REPLACE FUNCTION public.set_whatsapp_chcall_config(
  _inbox_id UUID,
  _account_id TEXT,
  _chcall_inbox_id TEXT,
  _access_token TEXT,
  _inbox_identifier TEXT,
  _enabled BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider TEXT;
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

  IF _enabled AND (
    COALESCE(BTRIM(_account_id), '') = '' OR
    COALESCE(BTRIM(_chcall_inbox_id), '') = '' OR
    COALESCE(BTRIM(_access_token), '') = '' OR
    COALESCE(BTRIM(_inbox_identifier), '') = ''
  ) THEN
    RAISE EXCEPTION 'Account ID, Inbox ID, Access Token e Inbox Identifier são obrigatórios';
  END IF;

  INSERT INTO public.whatsapp_inbox_secrets (
    inbox_id, chcall_account_id, chcall_inbox_id,
    chcall_access_token, chcall_inbox_identifier, chcall_enabled, updated_at
  ) VALUES (
    _inbox_id, NULLIF(BTRIM(_account_id), ''), NULLIF(BTRIM(_chcall_inbox_id), ''),
    NULLIF(BTRIM(_access_token), ''), NULLIF(BTRIM(_inbox_identifier), ''), COALESCE(_enabled, false), now()
  )
  ON CONFLICT (inbox_id) DO UPDATE SET
    chcall_account_id = EXCLUDED.chcall_account_id,
    chcall_inbox_id = EXCLUDED.chcall_inbox_id,
    chcall_access_token = CASE WHEN EXCLUDED.chcall_access_token IS NULL THEN whatsapp_inbox_secrets.chcall_access_token ELSE EXCLUDED.chcall_access_token END,
    chcall_inbox_identifier = EXCLUDED.chcall_inbox_identifier,
    chcall_enabled = EXCLUDED.chcall_enabled,
    updated_at = now();

  RETURN jsonb_build_object('ok', true, 'enabled', COALESCE(_enabled, false));
END;
$$;

REVOKE ALL ON FUNCTION public.set_whatsapp_chcall_config(UUID,TEXT,TEXT,TEXT,TEXT,BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_whatsapp_chcall_config(UUID,TEXT,TEXT,TEXT,TEXT,BOOLEAN) TO authenticated;
