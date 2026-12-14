-- Allow the already-supported provider adapters to be created per inbox.
-- Credentials continue to be written only to whatsapp_inbox_secrets.
CREATE OR REPLACE FUNCTION public.create_whatsapp_inbox_with_provider(
  _name TEXT,
  _provider TEXT,
  _api_url TEXT DEFAULT NULL,
  _api_key TEXT DEFAULT NULL,
  _instance TEXT DEFAULT NULL,
  _meta_phone_number_id TEXT DEFAULT NULL,
  _meta_access_token TEXT DEFAULT NULL,
  _meta_api_version TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id UUID;
  v_secret TEXT;
  v_url TEXT;
  v_instance TEXT;
  v_is_meta BOOLEAN := _provider = 'meta_cloud_api';
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem criar caixas WhatsApp';
  END IF;

  IF COALESCE(BTRIM(_name), '') = '' THEN
    RAISE EXCEPTION 'Informe o nome da caixa';
  END IF;

  IF _provider NOT IN ('evolution_api', 'go_evolution_api', 'astracall_api', 'chcall_api', 'meta_cloud_api') THEN
    RAISE EXCEPTION 'Provider não suportado: %', _provider;
  END IF;

  IF v_is_meta THEN
    IF COALESCE(BTRIM(_meta_phone_number_id), '') = '' OR COALESCE(BTRIM(_meta_access_token), '') = '' OR COALESCE(BTRIM(_meta_api_version), '') = '' THEN
      RAISE EXCEPTION 'Meta Cloud API exige Phone Number ID, Access Token e versão Graph API';
    END IF;
    IF _meta_api_version !~ '^v[0-9]+[.][0-9]+$' THEN
      RAISE EXCEPTION 'Versão Graph API inválida';
    END IF;
    v_url := 'https://graph.facebook.com';
    v_instance := BTRIM(_meta_phone_number_id);
  ELSE
    IF COALESCE(BTRIM(_api_url), '') = '' OR COALESCE(BTRIM(_api_key), '') = '' OR COALESCE(BTRIM(_instance), '') = '' THEN
      RAISE EXCEPTION 'O provider escolhido exige URL da API, API Key e identificador da sessão/instância';
    END IF;
    IF _api_url !~ '^https?://' THEN
      RAISE EXCEPTION 'A URL da API deve começar com http:// ou https://';
    END IF;
    v_url := regexp_replace(BTRIM(_api_url), '/+$', '');
    v_instance := BTRIM(_instance);
  END IF;

  v_secret := encode(extensions.gen_random_bytes(24), 'hex');

  INSERT INTO public.whatsapp_inboxes (
    organization_id, name, evolution_api_url, instance_name, status, provider
  ) VALUES (
    '00000000-0000-0000-0000-000000000000', BTRIM(_name), v_url, v_instance, 'disconnected', _provider
  ) RETURNING id INTO v_id;

  INSERT INTO public.whatsapp_inbox_secrets (
    inbox_id, evolution_api_key, webhook_secret,
    meta_access_token, meta_phone_number_id, meta_api_version
  ) VALUES (
    v_id,
    CASE WHEN NOT v_is_meta THEN BTRIM(_api_key) ELSE NULL END,
    v_secret,
    CASE WHEN v_is_meta THEN BTRIM(_meta_access_token) ELSE NULL END,
    CASE WHEN v_is_meta THEN BTRIM(_meta_phone_number_id) ELSE NULL END,
    CASE WHEN v_is_meta THEN BTRIM(_meta_api_version) ELSE NULL END
  );

  RETURN jsonb_build_object('id', v_id, 'provider', _provider, 'webhook_secret', v_secret);
END;
$$;

REVOKE ALL ON FUNCTION public.create_whatsapp_inbox_with_provider(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_inbox_with_provider(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT) TO authenticated;
