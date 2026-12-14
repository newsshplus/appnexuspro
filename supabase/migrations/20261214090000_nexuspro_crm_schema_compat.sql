-- NexusPro 2027 · Pré-requisitos compatíveis para as etapas CRM 2–4.
-- Migration estritamente aditiva: não altera crm_customers nem apaga dados.
-- A tabela whatsapp_conversations já existe em instalações anteriores, mas
-- ainda não possui o campo opcional de responsável usado pelo CRM novo.

ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS assigned_to UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attname = 'assigned_to'
     AND NOT a.attisdropped
    WHERE c.conrelid = 'public.whatsapp_conversations'::regclass
      AND c.contype = 'f'
      AND c.conkey = ARRAY[a.attnum]::SMALLINT[]
      AND c.confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.whatsapp_conversations
      ADD CONSTRAINT whatsapp_conversations_assigned_to_auth_users_fkey
      FOREIGN KEY (assigned_to)
      REFERENCES auth.users(id)
      ON DELETE SET NULL;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS whatsapp_conversations_assigned_to_idx
  ON public.whatsapp_conversations(assigned_to);

-- Helpers mínimos exigidos pelas migrations CRM. Não executar a migration
-- histórica de PIN/segurança inteira, que também altera dados de system_settings.
CREATE OR REPLACE FUNCTION public.app_is_admin(_uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
     AND (_uid = auth.uid() OR auth.role() = 'service_role')
     AND EXISTS (
       SELECT 1
       FROM public.user_roles r
       WHERE r.user_id = _uid
         AND r.role::text = 'admin'
     );
$$;

CREATE OR REPLACE FUNCTION public.app_can_read_inbox(_uid UUID, _inbox UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
     AND _inbox IS NOT NULL
     AND (_uid = auth.uid() OR auth.role() = 'service_role')
     AND (
       public.app_is_admin(_uid)
       OR EXISTS (
         SELECT 1
         FROM public.whatsapp_inbox_permissions p
         WHERE p.user_id = _uid
           AND p.inbox_id = _inbox
           AND COALESCE(p.can_read, TRUE)
       )
     );
$$;

REVOKE ALL ON FUNCTION public.app_is_admin(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_can_read_inbox(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_admin(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_can_read_inbox(UUID, UUID) TO authenticated, service_role;

COMMENT ON COLUMN public.whatsapp_conversations.assigned_to IS
  'Responsável comercial opcional da conversa, sincronizado com a carteira CRM.';
