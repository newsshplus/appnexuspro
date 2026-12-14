-- Configure credentials for already-installed AstraCall and GoEvolution servers.
-- This updates only the selected inbox and its private secret row; it never creates or reinstalls a provider session.
CREATE OR REPLACE FUNCTION public.set_whatsapp_provider_credentials(
  _inbox_id UUID,
  _api_url TEXT,
  _instance TEXT,
  _api_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider TEXT;
  v_url TEXT := regexp_replace(BTRIM(COALESCE(_api_url, '')), '/+$', '');
  v_instance TEXT := BTRIM(COALESCE(_instance, ''));
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem alterar credenciais WhatsApp';
  END IF;

  SELECT provider INTO v_provider
  FROM public.whatsapp_inboxes
  WHERE id = _inbox_id
  FOR UPDATE;

  IF v_provider IS NULL OR v_provider NOT IN ('astracall_api', 'go_evolution_api') THEN
    RAISE EXCEPTION 'Esta configuração só está disponível para AstraCall e GoEvolution';
  END IF;
  IF v_url = '' OR v_url !~ '^https?://' THEN
    RAISE EXCEPTION 'Informe a URL HTTP ou HTTPS do servidor já instalado';
  END IF;
  IF v_instance = '' THEN
    RAISE EXCEPTION 'Informe o nome ou ID da sessão já existente';
  END IF;

  UPDATE public.whatsapp_inboxes
  SET evolution_api_url = v_url,
      instance_name = v_instance
  WHERE id = _inbox_id;

  UPDATE public.whatsapp_inbox_secrets
  SET evolution_api_key = COALESCE(NULLIF(BTRIM(_api_key), ''), evolution_api_key),
      updated_at = now()
  WHERE inbox_id = _inbox_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A caixa não possui registo privado de credenciais. Recarregue a configuração antes de continuar.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.whatsapp_inbox_secrets
    WHERE inbox_id = _inbox_id AND COALESCE(evolution_api_key, '') <> ''
  ) THEN
    RAISE EXCEPTION 'Informe a API Key ou token do servidor';
  END IF;

  RETURN jsonb_build_object('ok', true, 'provider', v_provider, 'configured', true);
END;
$$;

REVOKE ALL ON FUNCTION public.set_whatsapp_provider_credentials(UUID,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_whatsapp_provider_credentials(UUID,TEXT,TEXT,TEXT) TO authenticated;
