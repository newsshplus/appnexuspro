-- Devolve apenas os WABA IDs às interfaces administrativas; tokens e App Secrets permanecem no cofre privado.
CREATE OR REPLACE FUNCTION public.list_whatsapp_meta_waba_ids()
RETURNS TABLE (inbox_id UUID, meta_waba_id TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem consultar os WABA IDs';
  END IF;

  RETURN QUERY
  SELECT s.inbox_id, s.meta_waba_id
    FROM public.whatsapp_inbox_secrets s
   WHERE s.meta_waba_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.list_whatsapp_meta_waba_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_whatsapp_meta_waba_ids() TO authenticated;
