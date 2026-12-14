-- Corrige políticas legadas demasiado permissivas nas tabelas do WhatsApp.
-- O ambiente NexusPro ainda tinha políticas auth_all_* que davam acesso global
-- a qualquer utilizador autenticado, mesmo após a migração de validação final.
DO $$
DECLARE
  tbl TEXT;
  pol RECORD;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'whatsapp_inboxes',
    'whatsapp_conversations',
    'whatsapp_messages',
    'whatsapp_inbox_permissions'
  ] LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, tbl);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', tbl);
  END LOOP;
END $$;

CREATE POLICY rls_wa_inboxes_select ON public.whatsapp_inboxes
  FOR SELECT TO authenticated
  USING (public.app_can_read_inbox(auth.uid(), id));
CREATE POLICY rls_wa_inboxes_insert ON public.whatsapp_inboxes
  FOR INSERT TO authenticated
  WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_inboxes_update ON public.whatsapp_inboxes
  FOR UPDATE TO authenticated
  USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_inboxes_delete ON public.whatsapp_inboxes
  FOR DELETE TO authenticated
  USING (public.app_is_admin(auth.uid()));

CREATE POLICY rls_wa_conv_select ON public.whatsapp_conversations
  FOR SELECT TO authenticated
  USING (public.app_can_read_inbox(auth.uid(), inbox_id));
CREATE POLICY rls_wa_conv_update ON public.whatsapp_conversations
  FOR UPDATE TO authenticated
  USING (public.app_can_read_inbox(auth.uid(), inbox_id))
  WITH CHECK (public.app_can_read_inbox(auth.uid(), inbox_id));
CREATE POLICY rls_wa_conv_delete ON public.whatsapp_conversations
  FOR DELETE TO authenticated
  USING (public.app_is_admin(auth.uid()));

CREATE POLICY rls_wa_msg_select ON public.whatsapp_messages
  FOR SELECT TO authenticated
  USING (public.app_can_read_inbox(auth.uid(), inbox_id));
CREATE POLICY rls_wa_msg_delete ON public.whatsapp_messages
  FOR DELETE TO authenticated
  USING (public.app_is_admin(auth.uid()));

CREATE POLICY rls_wa_perm_select ON public.whatsapp_inbox_permissions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_perm_insert ON public.whatsapp_inbox_permissions
  FOR INSERT TO authenticated
  WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_perm_update ON public.whatsapp_inbox_permissions
  FOR UPDATE TO authenticated
  USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));
CREATE POLICY rls_wa_perm_delete ON public.whatsapp_inbox_permissions
  FOR DELETE TO authenticated
  USING (public.app_is_admin(auth.uid()));
