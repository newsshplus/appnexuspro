-- Etapa 9/9: validação final e isolamento de permissões do WhatsApp.
-- As políticas antigas permitiam que qualquer utilizador autenticado lesse e
-- inserisse eventos de handoff e alterasse a própria matriz de permissões.

DROP POLICY IF EXISTS "Authenticated users can read WhatsApp handoff events"
  ON public.whatsapp_handoff_events;
DROP POLICY IF EXISTS "Authenticated users can create WhatsApp handoff events"
  ON public.whatsapp_handoff_events;

CREATE POLICY "Users can read handoff events for accessible inboxes"
  ON public.whatsapp_handoff_events
  FOR SELECT TO authenticated
  USING (
    public.app_is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.whatsapp_inbox_permissions p
      WHERE p.inbox_id = whatsapp_handoff_events.inbox_id
        AND p.user_id = auth.uid()
        AND COALESCE(p.can_read, false) = true
    )
  );

CREATE POLICY "Users can create handoff events for accessible inboxes"
  ON public.whatsapp_handoff_events
  FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND (
      public.app_is_admin(auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.whatsapp_inbox_permissions p
        WHERE p.inbox_id = whatsapp_handoff_events.inbox_id
          AND p.user_id = auth.uid()
          AND COALESCE(p.can_read, false) = true
      )
    )
  );

-- Cada utilizador consulta apenas as próprias permissões. A gestão da matriz
-- de acesso fica reservada aos administradores.
DROP POLICY IF EXISTS "Allow all for whatsapp_inbox_permissions"
  ON public.whatsapp_inbox_permissions;
DROP POLICY IF EXISTS "Users can read own WhatsApp inbox permissions"
  ON public.whatsapp_inbox_permissions;
DROP POLICY IF EXISTS "Admins can manage WhatsApp inbox permissions"
  ON public.whatsapp_inbox_permissions;

CREATE POLICY "Users can read own WhatsApp inbox permissions"
  ON public.whatsapp_inbox_permissions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.app_is_admin(auth.uid()));

CREATE POLICY "Admins can manage WhatsApp inbox permissions"
  ON public.whatsapp_inbox_permissions
  FOR ALL TO authenticated
  USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));

GRANT SELECT, INSERT ON public.whatsapp_handoff_events TO authenticated;
GRANT SELECT ON public.whatsapp_inbox_permissions TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.whatsapp_inbox_permissions TO authenticated;
