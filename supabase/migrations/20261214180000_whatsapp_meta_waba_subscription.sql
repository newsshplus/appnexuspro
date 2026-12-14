-- Meta Cloud API: guardar o WABA ID no cofre privado e permitir subscrição explícita.
ALTER TABLE public.whatsapp_inbox_secrets
  ADD COLUMN IF NOT EXISTS meta_waba_id TEXT;

CREATE OR REPLACE FUNCTION public.set_whatsapp_meta_waba_id(
  _inbox_id UUID,
  _waba_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem configurar a conta WhatsApp Business';
  END IF;

  IF COALESCE(BTRIM(_waba_id), '') = '' OR BTRIM(_waba_id) !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Informe um WABA ID numérico válido';
  END IF;

  UPDATE public.whatsapp_inbox_secrets s
     SET meta_waba_id = BTRIM(_waba_id),
         updated_at = now()
    FROM public.whatsapp_inboxes i
   WHERE s.inbox_id = i.id
     AND i.id = _inbox_id
     AND i.provider = 'meta_cloud_api';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caixa Meta não encontrada ou sem cofre de credenciais';
  END IF;

  RETURN jsonb_build_object('ok', true, 'configured', true);
END;
$$;

REVOKE ALL ON FUNCTION public.set_whatsapp_meta_waba_id(UUID,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_whatsapp_meta_waba_id(UUID,TEXT) TO authenticated;
