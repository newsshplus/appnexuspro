-- ============================================================================
-- FASE 1 / SEGURANÇA — Parte B: segredos das caixas de WhatsApp fora da tabela pública
-- APLICAR SOMENTE DEPOIS de publicar as funções whatsapp-send e whatsapp-webhook novas
-- (elas passam a ler os segredos de whatsapp_inbox_secrets, com reserva nas colunas antigas).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_inbox_secrets (
  inbox_id UUID PRIMARY KEY REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  evolution_api_key TEXT,
  webhook_secret TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_inbox_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_inbox_secrets FROM anon, authenticated;   -- só service role

-- Copia o que existe hoje e limpa as colunas antigas (as colunas continuam, vazias, por compatibilidade).
INSERT INTO public.whatsapp_inbox_secrets (inbox_id, evolution_api_key, webhook_secret)
SELECT id, evolution_api_key, webhook_secret FROM public.whatsapp_inboxes
ON CONFLICT (inbox_id) DO NOTHING;

ALTER TABLE public.whatsapp_inboxes ALTER COLUMN evolution_api_key DROP NOT NULL;
UPDATE public.whatsapp_inboxes i SET evolution_api_key = NULL, webhook_secret = NULL
 WHERE EXISTS (SELECT 1 FROM public.whatsapp_inbox_secrets s WHERE s.inbox_id = i.id);

-- RPCs (somente admin) -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_whatsapp_inbox(_name TEXT, _url TEXT, _key TEXT, _instance TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_id UUID; v_secret TEXT;
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN RAISE EXCEPTION 'Apenas administradores'; END IF;
  IF COALESCE(_name,'') = '' OR COALESCE(_url,'') = '' OR COALESCE(_key,'') = '' OR COALESCE(_instance,'') = '' THEN
    RAISE EXCEPTION 'Preencha todos os campos';
  END IF;
  v_secret := encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO public.whatsapp_inboxes (organization_id, name, evolution_api_url, instance_name, status)
  VALUES ('00000000-0000-0000-0000-000000000000', _name, regexp_replace(_url, '/+$', ''), _instance, 'disconnected')
  RETURNING id INTO v_id;
  INSERT INTO public.whatsapp_inbox_secrets (inbox_id, evolution_api_key, webhook_secret) VALUES (v_id, _key, v_secret);
  RETURN jsonb_build_object('id', v_id, 'webhook_secret', v_secret);
END $$;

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

REVOKE ALL ON FUNCTION public.create_whatsapp_inbox(TEXT,TEXT,TEXT,TEXT), public.list_whatsapp_inbox_webhooks(),
                       public.set_whatsapp_inbox_key(UUID,TEXT), public.rotate_whatsapp_webhook_secret(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_inbox(TEXT,TEXT,TEXT,TEXT), public.list_whatsapp_inbox_webhooks(),
                          public.set_whatsapp_inbox_key(UUID,TEXT), public.rotate_whatsapp_webhook_secret(UUID) TO authenticated;
