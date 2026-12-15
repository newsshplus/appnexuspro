-- ===== 20261214090000_nexuspro_crm_schema_compat =====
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

-- ===== 20261214100000_nexuspro_crm_core =====
-- NexusPro 2027 · Etapa 2/8
-- CRM comercial e ficha 360, ligados às conversas WhatsApp existentes.
-- Esta migration é aditiva: não remove nem altera os registos de origem.

CREATE TABLE IF NOT EXISTS public.crm_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
  full_name TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT GENERATED ALWAYS AS (NULLIF(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), '')) STORED,
  email TEXT,
  email_normalized TEXT GENERATED ALWAYS AS (NULLIF(LOWER(BTRIM(COALESCE(email, ''))), '')) STORED,
  company TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'whatsapp', 'magento', 'pdv', 'import')),
  lifecycle_stage TEXT NOT NULL DEFAULT 'lead' CHECK (lifecycle_stage IN ('lead', 'prospect', 'customer', 'inactive')),
  assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_contacts_org_phone_unique
  ON public.crm_contacts(organization_id, phone_normalized)
  WHERE phone_normalized IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_contacts_org_email_idx
  ON public.crm_contacts(organization_id, email_normalized)
  WHERE email_normalized IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_contacts_assigned_updated_idx
  ON public.crm_contacts(assigned_to, updated_at DESC);
CREATE INDEX IF NOT EXISTS crm_contacts_org_stage_idx
  ON public.crm_contacts(organization_id, lifecycle_stage, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_contact_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'magento', 'pdv', 'website', 'manual', 'other')),
  conversation_id UUID REFERENCES public.whatsapp_conversations(id) ON DELETE SET NULL,
  inbox_id UUID REFERENCES public.whatsapp_inboxes(id) ON DELETE SET NULL,
  external_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id)
);
CREATE INDEX IF NOT EXISTS crm_contact_channels_contact_idx
  ON public.crm_contact_channels(contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'qualified', 'proposal', 'negotiation', 'won', 'lost')),
  amount NUMERIC(14,2),
  currency TEXT NOT NULL DEFAULT 'EUR',
  probability SMALLINT NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  expected_close_at DATE,
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_opportunities_stage_updated_idx
  ON public.crm_opportunities(stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS crm_opportunities_contact_idx
  ON public.crm_opportunities(contact_id);

CREATE TABLE IF NOT EXISTS public.crm_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  due_at TIMESTAMPTZ,
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_tasks_owner_due_idx
  ON public.crm_tasks(owner_user_id, status, due_at);
CREATE INDEX IF NOT EXISTS crm_tasks_contact_idx
  ON public.crm_tasks(contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.crm_timeline_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  channel TEXT NOT NULL DEFAULT 'system',
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_timeline_contact_time_idx
  ON public.crm_timeline_events(contact_id, occurred_at DESC);

-- As funções confirmam a identidade autenticada e centralizam o escopo do CRM.
CREATE OR REPLACE FUNCTION public.crm_can_access_contact(_contact_id UUID, _uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
    AND _uid = auth.uid()
    AND (
      public.app_is_admin(_uid)
      OR EXISTS (
        SELECT 1 FROM public.crm_contacts c
        WHERE c.id = _contact_id AND c.assigned_to = _uid
      )
      OR EXISTS (
        SELECT 1
        FROM public.crm_contact_channels cc
        JOIN public.whatsapp_conversations wc ON wc.id = cc.conversation_id
        WHERE cc.contact_id = _contact_id
          AND wc.inbox_id IS NOT NULL
          AND public.app_can_read_inbox(_uid, wc.inbox_id)
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.crm_can_manage_contact(_contact_id UUID, _uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
    AND _uid = auth.uid()
    AND (
      public.app_is_admin(_uid)
      OR EXISTS (
        SELECT 1 FROM public.crm_contacts c
        WHERE c.id = _contact_id AND c.assigned_to = _uid
      )
    );
$$;

REVOKE ALL ON FUNCTION public.crm_can_access_contact(UUID, UUID),
  public.crm_can_manage_contact(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_can_access_contact(UUID, UUID),
  public.crm_can_manage_contact(UUID, UUID) TO authenticated, service_role;

ALTER TABLE public.crm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_contact_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_timeline_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_contacts_select ON public.crm_contacts;
CREATE POLICY crm_contacts_select ON public.crm_contacts
  FOR SELECT TO authenticated USING (public.crm_can_access_contact(id, auth.uid()));
DROP POLICY IF EXISTS crm_contacts_insert ON public.crm_contacts;
CREATE POLICY crm_contacts_insert ON public.crm_contacts
  FOR INSERT TO authenticated WITH CHECK (
    created_by = auth.uid()
    AND (assigned_to = auth.uid() OR public.app_is_admin(auth.uid()))
  );
DROP POLICY IF EXISTS crm_contacts_update ON public.crm_contacts;
CREATE POLICY crm_contacts_update ON public.crm_contacts
  FOR UPDATE TO authenticated
  USING (public.crm_can_manage_contact(id, auth.uid()))
  WITH CHECK (public.crm_can_manage_contact(id, auth.uid()));
DROP POLICY IF EXISTS crm_contacts_delete ON public.crm_contacts;
CREATE POLICY crm_contacts_delete ON public.crm_contacts
  FOR DELETE TO authenticated USING (public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS crm_channels_select ON public.crm_contact_channels;
CREATE POLICY crm_channels_select ON public.crm_contact_channels
  FOR SELECT TO authenticated USING (public.crm_can_access_contact(contact_id, auth.uid()));
DROP POLICY IF EXISTS crm_channels_manage ON public.crm_contact_channels;
CREATE POLICY crm_channels_manage ON public.crm_contact_channels
  FOR ALL TO authenticated
  USING (public.crm_can_manage_contact(contact_id, auth.uid()))
  WITH CHECK (public.crm_can_manage_contact(contact_id, auth.uid()));

DROP POLICY IF EXISTS crm_opportunities_select ON public.crm_opportunities;
CREATE POLICY crm_opportunities_select ON public.crm_opportunities
  FOR SELECT TO authenticated USING (public.crm_can_access_contact(contact_id, auth.uid()));
DROP POLICY IF EXISTS crm_opportunities_manage ON public.crm_opportunities;
CREATE POLICY crm_opportunities_manage ON public.crm_opportunities
  FOR ALL TO authenticated
  USING (public.crm_can_manage_contact(contact_id, auth.uid()))
  WITH CHECK (public.crm_can_manage_contact(contact_id, auth.uid()));

DROP POLICY IF EXISTS crm_tasks_select ON public.crm_tasks;
CREATE POLICY crm_tasks_select ON public.crm_tasks
  FOR SELECT TO authenticated USING (public.crm_can_access_contact(contact_id, auth.uid()));
DROP POLICY IF EXISTS crm_tasks_manage ON public.crm_tasks;
CREATE POLICY crm_tasks_manage ON public.crm_tasks
  FOR ALL TO authenticated
  USING (public.crm_can_manage_contact(contact_id, auth.uid()))
  WITH CHECK (public.crm_can_manage_contact(contact_id, auth.uid()));

DROP POLICY IF EXISTS crm_timeline_select ON public.crm_timeline_events;
CREATE POLICY crm_timeline_select ON public.crm_timeline_events
  FOR SELECT TO authenticated USING (public.crm_can_access_contact(contact_id, auth.uid()));
DROP POLICY IF EXISTS crm_timeline_insert ON public.crm_timeline_events;
CREATE POLICY crm_timeline_insert ON public.crm_timeline_events
  FOR INSERT TO authenticated WITH CHECK (
    actor_user_id = auth.uid()
    AND public.crm_can_manage_contact(contact_id, auth.uid())
  );
-- Timeline append-only para utilizadores autenticados: sem UPDATE/DELETE.

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_contacts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_contact_channels TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_opportunities TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_tasks TO authenticated;
GRANT SELECT, INSERT ON public.crm_timeline_events TO authenticated;
REVOKE ALL ON public.crm_contacts, public.crm_contact_channels, public.crm_opportunities,
  public.crm_tasks, public.crm_timeline_events FROM anon;

CREATE OR REPLACE FUNCTION public.crm_touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_contacts_touch_updated_at ON public.crm_contacts;
CREATE TRIGGER crm_contacts_touch_updated_at BEFORE UPDATE ON public.crm_contacts
  FOR EACH ROW EXECUTE FUNCTION public.crm_touch_updated_at();
DROP TRIGGER IF EXISTS crm_opportunities_touch_updated_at ON public.crm_opportunities;
CREATE TRIGGER crm_opportunities_touch_updated_at BEFORE UPDATE ON public.crm_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.crm_touch_updated_at();
DROP TRIGGER IF EXISTS crm_tasks_touch_updated_at ON public.crm_tasks;
CREATE TRIGGER crm_tasks_touch_updated_at BEFORE UPDATE ON public.crm_tasks
  FOR EACH ROW EXECUTE FUNCTION public.crm_touch_updated_at();

CREATE OR REPLACE FUNCTION public.crm_log_contact_change()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_summary TEXT; v_type TEXT; v_details JSONB := '{}'::jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_type := 'contact.created';
    v_summary := 'Cliente criado no CRM';
    v_details := jsonb_build_object('source', NEW.source, 'stage', NEW.lifecycle_stage);
    INSERT INTO public.crm_timeline_events(contact_id, event_type, summary, details, channel, actor_user_id)
    VALUES (NEW.id, v_type, v_summary, v_details, 'system', NEW.created_by);
    RETURN NEW;
  END IF;

  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
    v_type := 'contact.owner_changed';
    v_summary := 'Responsável do cliente alterado';
    v_details := jsonb_build_object('previous_owner', OLD.assigned_to, 'new_owner', NEW.assigned_to);
  ELSIF OLD.lifecycle_stage IS DISTINCT FROM NEW.lifecycle_stage THEN
    v_type := 'contact.stage_changed';
    v_summary := 'Etapa do cliente alterada';
    v_details := jsonb_build_object('previous_stage', OLD.lifecycle_stage, 'new_stage', NEW.lifecycle_stage);
  ELSE
    v_type := 'contact.updated';
    v_summary := 'Dados do cliente actualizados';
    v_details := jsonb_build_object('changed_fields',
      (SELECT COALESCE(jsonb_agg(k), '[]'::jsonb)
       FROM jsonb_each(to_jsonb(NEW)) n(k,v)
       JOIN jsonb_each(to_jsonb(OLD)) o(k,v) USING (k)
       WHERE n.v IS DISTINCT FROM o.v AND n.k NOT IN ('updated_at')));
  END IF;
  INSERT INTO public.crm_timeline_events(contact_id, event_type, summary, details, channel, actor_user_id)
  VALUES (NEW.id, v_type, v_summary, v_details, 'system', auth.uid());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_contacts_log_change ON public.crm_contacts;
CREATE TRIGGER crm_contacts_log_change
  AFTER INSERT OR UPDATE ON public.crm_contacts
  FOR EACH ROW EXECUTE FUNCTION public.crm_log_contact_change();

-- Importação inicial: uma ficha por telefone normalizado e organização.
-- Mantém todas as conversas originais ligadas à ficha através da tabela de canais.
WITH normalized_conversations AS (
  SELECT DISTINCT ON (organization_id, NULLIF(regexp_replace(COALESCE(contact_phone, ''), '[^0-9]', '', 'g'), ''))
    organization_id,
    NULLIF(regexp_replace(COALESCE(contact_phone, ''), '[^0-9]', '', 'g'), '') AS phone_normalized,
    contact_phone,
    contact_name,
    assigned_to,
    id AS conversation_id,
    inbox_id,
    last_message_at
  FROM public.whatsapp_conversations
  WHERE NULLIF(regexp_replace(COALESCE(contact_phone, ''), '[^0-9]', '', 'g'), '') IS NOT NULL
  ORDER BY organization_id,
    NULLIF(regexp_replace(COALESCE(contact_phone, ''), '[^0-9]', '', 'g'), ''),
    last_message_at DESC NULLS LAST
)
INSERT INTO public.crm_contacts(organization_id, full_name, phone, source, assigned_to)
SELECT organization_id, COALESCE(NULLIF(BTRIM(contact_name), ''), contact_phone),
       contact_phone, 'whatsapp', assigned_to
FROM normalized_conversations
ON CONFLICT (organization_id, phone_normalized)
  WHERE phone_normalized IS NOT NULL
DO NOTHING;

INSERT INTO public.crm_contact_channels(contact_id, channel, conversation_id, inbox_id, external_id)
SELECT c.id, 'whatsapp', w.id, w.inbox_id, w.id::text
FROM public.whatsapp_conversations w
JOIN public.crm_contacts c
  ON c.organization_id = w.organization_id
 AND c.phone_normalized = NULLIF(regexp_replace(COALESCE(w.contact_phone, ''), '[^0-9]', '', 'g'), '')
WHERE NULLIF(regexp_replace(COALESCE(w.contact_phone, ''), '[^0-9]', '', 'g'), '') IS NOT NULL
ON CONFLICT (conversation_id) DO NOTHING;


-- Regista também alterações no funil e nas tarefas na timeline do cliente.
CREATE OR REPLACE FUNCTION public.crm_log_related_activity()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old JSONB := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  v_new JSONB := to_jsonb(NEW);
  v_type TEXT;
  v_summary TEXT;
  v_actor UUID;
  v_details JSONB;
BEGIN
  v_actor := COALESCE(NULLIF(v_new->>'created_by', '')::UUID, auth.uid());

  IF TG_TABLE_NAME = 'crm_opportunities' THEN
    IF TG_OP = 'INSERT' THEN
      v_type := 'opportunity.created';
      v_summary := 'Oportunidade criada: ' || COALESCE(v_new->>'title', 'Sem título');
    ELSIF v_old->>'stage' IS DISTINCT FROM v_new->>'stage' THEN
      v_type := 'opportunity.stage_changed';
      v_summary := 'Oportunidade alterada para ' || COALESCE(v_new->>'stage', 'sem etapa');
    ELSE
      v_type := 'opportunity.updated';
      v_summary := 'Oportunidade actualizada: ' || COALESCE(v_new->>'title', 'Sem título');
    END IF;
    v_details := jsonb_build_object(
      'opportunity_id', v_new->>'id',
      'title', v_new->>'title',
      'previous_stage', v_old->>'stage',
      'stage', v_new->>'stage',
      'amount', v_new->>'amount'
    );
  ELSE
    IF TG_OP = 'INSERT' THEN
      v_type := 'task.created';
      v_summary := 'Tarefa criada: ' || COALESCE(v_new->>'title', 'Sem título');
    ELSIF v_old->>'status' IS DISTINCT FROM v_new->>'status' THEN
      v_type := 'task.status_changed';
      v_summary := 'Tarefa alterada para ' || COALESCE(v_new->>'status', 'sem estado');
    ELSE
      v_type := 'task.updated';
      v_summary := 'Tarefa actualizada: ' || COALESCE(v_new->>'title', 'Sem título');
    END IF;
    v_details := jsonb_build_object(
      'task_id', v_new->>'id',
      'title', v_new->>'title',
      'previous_status', v_old->>'status',
      'status', v_new->>'status',
      'due_at', v_new->>'due_at'
    );
  END IF;

  INSERT INTO public.crm_timeline_events(contact_id, event_type, summary, details, channel, actor_user_id)
  VALUES ((v_new->>'contact_id')::UUID, v_type, v_summary, v_details, 'crm', v_actor);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_opportunities_log_activity ON public.crm_opportunities;
CREATE TRIGGER crm_opportunities_log_activity
  AFTER INSERT OR UPDATE ON public.crm_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.crm_log_related_activity();

DROP TRIGGER IF EXISTS crm_tasks_log_activity ON public.crm_tasks;
CREATE TRIGGER crm_tasks_log_activity
  AFTER INSERT OR UPDATE ON public.crm_tasks
  FOR EACH ROW EXECUTE FUNCTION public.crm_log_related_activity();

-- ===== 20261214120000_crm_permanent_ownership =====
-- NexusPro 2027 · Etapa 3/8
-- Carteira permanente, transferência explícita e histórico imutável de responsáveis.
-- Nenhuma regra de expiração por dias/meses é criada.

CREATE TABLE IF NOT EXISTS public.crm_contact_ownership_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE RESTRICT,
  -- IDs sem FK: preservam a identidade histórica mesmo se a conta for eliminada.
  previous_owner_id UUID,
  new_owner_id UUID,
  action TEXT NOT NULL CHECK (action IN ('assigned', 'transferred', 'released', 'imported')),
  reason TEXT,
  actor_user_id UUID,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_owner_history_contact_time_idx
  ON public.crm_contact_ownership_history(contact_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS crm_owner_history_previous_owner_idx
  ON public.crm_contact_ownership_history(previous_owner_id, occurred_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS crm_owner_history_import_once
  ON public.crm_contact_ownership_history(contact_id) WHERE action = 'imported';

ALTER TABLE public.crm_contact_ownership_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_owner_history_select ON public.crm_contact_ownership_history;
CREATE POLICY crm_owner_history_select ON public.crm_contact_ownership_history
  FOR SELECT TO authenticated
  USING (
    public.app_is_admin(auth.uid())
    OR previous_owner_id = auth.uid()
    OR new_owner_id = auth.uid()
    OR public.crm_can_access_contact(contact_id, auth.uid())
  );
GRANT SELECT ON public.crm_contact_ownership_history TO authenticated;
REVOKE ALL ON public.crm_contact_ownership_history FROM anon, PUBLIC;
-- Sem INSERT/UPDATE/DELETE directo: alterações só pelas funções e triggers abaixo.

-- Preserva o acesso de quem já foi responsável, mesmo depois de uma transferência.
CREATE OR REPLACE FUNCTION public.crm_can_access_contact(_contact_id UUID, _uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
    AND _uid = auth.uid()
    AND (
      public.app_is_admin(_uid)
      OR EXISTS (
        SELECT 1 FROM public.crm_contacts c
        WHERE c.id = _contact_id AND c.assigned_to = _uid
      )
      OR EXISTS (
        SELECT 1
        FROM public.crm_contact_channels cc
        JOIN public.whatsapp_conversations wc ON wc.id = cc.conversation_id
        WHERE cc.contact_id = _contact_id
          AND wc.inbox_id IS NOT NULL
          AND public.app_can_read_inbox(_uid, wc.inbox_id)
      )
      OR EXISTS (
        SELECT 1 FROM public.crm_contact_ownership_history h
        WHERE h.contact_id = _contact_id
          AND (h.previous_owner_id = _uid OR h.new_owner_id = _uid)
      )
    );
$$;
REVOKE ALL ON FUNCTION public.crm_can_access_contact(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_can_access_contact(UUID, UUID) TO authenticated, service_role;

-- Regista os responsáveis que já estavam atribuídos quando o CRM foi criado.
INSERT INTO public.crm_contact_ownership_history(
  contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
)
SELECT c.id, NULL, c.assigned_to, 'imported',
       'Responsável existente preservado durante a activação da carteira permanente',
       c.assigned_to
FROM public.crm_contacts c
WHERE c.assigned_to IS NOT NULL
ON CONFLICT (contact_id) WHERE action = 'imported' DO NOTHING;

-- Transferência só por acção explícita de administrador. O histórico e as conversas
-- ligadas são actualizados na mesma transacção.
CREATE OR REPLACE FUNCTION public.crm_transfer_contact(
  _contact_id UUID,
  _new_owner UUID,
  _reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous UUID;
  v_contact_name TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem transferir a carteira';
  END IF;
  IF _new_owner IS NULL THEN
    RAISE EXCEPTION 'Seleccione o novo responsável';
  END IF;

  SELECT assigned_to, full_name
    INTO v_previous, v_contact_name
    FROM public.crm_contacts
   WHERE id = _contact_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cliente não encontrado'; END IF;
  IF v_previous = _new_owner THEN
    RETURN jsonb_build_object('ok', true, 'changed', false, 'owner_id', _new_owner);
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.user_roles r
      JOIN public.seller_assignments sa ON sa.user_id = r.user_id
     WHERE r.user_id = _new_owner AND r.role::text = 'seller'
  ) THEN
    RAISE EXCEPTION 'O novo responsável não tem perfil de vendedor activo e atribuição comercial';
  END IF;

  PERFORM set_config('app.crm_owner_change', 'true', true);
  UPDATE public.crm_contacts SET assigned_to = _new_owner WHERE id = _contact_id;
  PERFORM set_config('app.crm_owner_change', 'false', true);

  INSERT INTO public.crm_contact_ownership_history(
    contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
  ) VALUES (
    _contact_id, v_previous, _new_owner,
    CASE WHEN v_previous IS NULL THEN 'assigned' ELSE 'transferred' END,
    NULLIF(BTRIM(_reason), ''), auth.uid()
  );

  UPDATE public.whatsapp_conversations wc
     SET assigned_to = _new_owner
    FROM public.crm_contact_channels cc
   WHERE cc.contact_id = _contact_id
     AND cc.conversation_id = wc.id;

  INSERT INTO public.crm_timeline_events(
    contact_id, event_type, summary, details, channel, actor_user_id
  ) VALUES (
    _contact_id,
    CASE WHEN v_previous IS NULL THEN 'contact.owner_assigned' ELSE 'contact.owner_transferred' END,
    CASE WHEN v_previous IS NULL THEN 'Responsável atribuído à carteira' ELSE 'Cliente transferido para outro responsável' END,
    jsonb_build_object('previous_owner', v_previous, 'new_owner', _new_owner, 'reason', NULLIF(BTRIM(_reason), '')),
    'crm', auth.uid()
  );

  RETURN jsonb_build_object('ok', true, 'changed', true, 'contact_id', _contact_id,
                            'contact_name', v_contact_name, 'previous_owner_id', v_previous,
                            'new_owner_id', _new_owner);
END;
$$;

REVOKE ALL ON FUNCTION public.crm_transfer_contact(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_transfer_contact(UUID, UUID, TEXT) TO authenticated;

-- Função interna: liberta a carteira de um vendedor desactivado sem apagar o histórico.
CREATE OR REPLACE FUNCTION public.crm_release_seller_contacts_internal(
  _seller_id UUID,
  _reason TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_ids UUID[];
  v_count INTEGER := 0;
BEGIN
  IF _seller_id IS NULL THEN RETURN 0; END IF;

  PERFORM set_config('app.crm_owner_change', 'true', true);
  WITH changed AS (
    UPDATE public.crm_contacts
       SET assigned_to = NULL
     WHERE assigned_to = _seller_id
     RETURNING id
  )
  SELECT COALESCE(array_agg(id), ARRAY[]::UUID[]) INTO v_contact_ids FROM changed;
  PERFORM set_config('app.crm_owner_change', 'false', true);

  v_count := COALESCE(array_length(v_contact_ids, 1), 0);
  IF v_count = 0 THEN RETURN 0; END IF;

  INSERT INTO public.crm_contact_ownership_history(
    contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
  )
  SELECT contact_id, _seller_id, NULL, 'released', COALESCE(NULLIF(BTRIM(_reason), ''), 'Vendedor desactivado'), auth.uid()
  FROM unnest(v_contact_ids) AS u(contact_id);

  UPDATE public.whatsapp_conversations wc
     SET assigned_to = NULL
    FROM public.crm_contact_channels cc
   WHERE cc.conversation_id = wc.id
     AND cc.contact_id = ANY(v_contact_ids);

  INSERT INTO public.crm_timeline_events(contact_id, event_type, summary, details, channel, actor_user_id)
  SELECT contact_id, 'contact.owner_released', 'Cliente devolvido à fila por desactivação do vendedor',
         jsonb_build_object('previous_owner', _seller_id, 'reason', _reason),
         'system', auth.uid()
  FROM unnest(v_contact_ids) AS u(contact_id);

  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.crm_release_seller_contacts_internal(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.crm_release_seller_contacts(
  _seller_id UUID,
  _reason TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.app_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem devolver carteiras à fila';
  END IF;
  RETURN public.crm_release_seller_contacts_internal(_seller_id, _reason);
END;
$$;
REVOKE ALL ON FUNCTION public.crm_release_seller_contacts(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_release_seller_contacts(UUID, TEXT) TO authenticated;

-- Se o papel seller for removido ou alterado, liberta automaticamente a carteira.
CREATE OR REPLACE FUNCTION public.crm_release_on_seller_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.role::text = 'seller' THEN
    PERFORM public.crm_release_seller_contacts_internal(OLD.user_id, 'Papel de vendedor removido');
  ELSIF TG_OP = 'UPDATE'
    AND OLD.role::text = 'seller'
    AND NEW.role::text <> 'seller' THEN
    PERFORM public.crm_release_seller_contacts_internal(OLD.user_id, 'Papel de vendedor desactivado');
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_release_on_seller_role_delete ON public.user_roles;
CREATE TRIGGER crm_release_on_seller_role_delete
  AFTER DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.crm_release_on_seller_role_change();
DROP TRIGGER IF EXISTS crm_release_on_seller_role_update ON public.user_roles;
CREATE TRIGGER crm_release_on_seller_role_update
  AFTER UPDATE OF role ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.crm_release_on_seller_role_change();

-- Também cobre o fluxo em que a última atribuição comercial do vendedor é removida.
CREATE OR REPLACE FUNCTION public.crm_release_on_last_seller_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.seller_assignments WHERE user_id = OLD.user_id) THEN
    PERFORM public.crm_release_seller_contacts_internal(OLD.user_id, 'Última atribuição comercial removida');
  END IF;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS crm_release_on_last_seller_assignment ON public.seller_assignments;
CREATE TRIGGER crm_release_on_last_seller_assignment
  AFTER DELETE ON public.seller_assignments
  FOR EACH ROW EXECUTE FUNCTION public.crm_release_on_last_seller_assignment();

-- Sincroniza conversas novas/alteradas com a ficha canónica.
-- Atribuição existente na ficha é sempre prioritária; uma conversa não pode
-- trocar o responsável por simples alteração de estado.
CREATE OR REPLACE FUNCTION public.crm_sync_whatsapp_contact_owner()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone TEXT;
  v_contact_id UUID;
  v_owner UUID;
  v_initial_owner UUID;
  v_rows INTEGER := 0;
BEGIN
  v_phone := NULLIF(regexp_replace(COALESCE(NEW.contact_phone, ''), '[^0-9]', '', 'g'), '');
  IF v_phone IS NULL THEN RETURN NEW; END IF;

  v_initial_owner := NULL;
  IF NEW.assigned_to IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_roles r
    JOIN public.seller_assignments sa ON sa.user_id = r.user_id
    WHERE r.user_id = NEW.assigned_to AND r.role::text = 'seller'
  ) THEN
    v_initial_owner := NEW.assigned_to;
  END IF;

  INSERT INTO public.crm_contacts(organization_id, full_name, phone, source, assigned_to)
  VALUES (
    NEW.organization_id,
    COALESCE(NULLIF(BTRIM(NEW.contact_name), ''), NEW.contact_phone),
    NEW.contact_phone,
    'whatsapp',
    v_initial_owner
  )
  ON CONFLICT (organization_id, phone_normalized)
    WHERE phone_normalized IS NOT NULL
  DO NOTHING;

  SELECT id, assigned_to INTO v_contact_id, v_owner
    FROM public.crm_contacts
   WHERE organization_id = NEW.organization_id
     AND phone_normalized = v_phone
   LIMIT 1;

  IF v_contact_id IS NULL THEN RETURN NEW; END IF;

  INSERT INTO public.crm_contact_channels(contact_id, channel, conversation_id, inbox_id, external_id)
  VALUES (v_contact_id, 'whatsapp', NEW.id, NEW.inbox_id, NEW.id::text)
  ON CONFLICT (conversation_id) DO NOTHING;

  IF v_owner IS NULL AND NEW.assigned_to IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.user_roles r
      JOIN public.seller_assignments sa ON sa.user_id = r.user_id
      WHERE r.user_id = NEW.assigned_to AND r.role::text = 'seller'
    ) THEN
      PERFORM set_config('app.crm_owner_change', 'true', true);
      UPDATE public.crm_contacts SET assigned_to = NEW.assigned_to
       WHERE id = v_contact_id AND assigned_to IS NULL
       RETURNING assigned_to INTO v_owner;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      PERFORM set_config('app.crm_owner_change', 'false', true);
      IF v_rows > 0 THEN
        INSERT INTO public.crm_contact_ownership_history(
          contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
        ) VALUES (v_contact_id, NULL, v_owner, 'assigned',
                  'Primeira atribuição recebida da caixa WhatsApp', auth.uid());
      ELSE
        SELECT assigned_to INTO v_owner FROM public.crm_contacts WHERE id = v_contact_id;
      END IF;
    ELSE
      UPDATE public.whatsapp_conversations SET assigned_to = NULL WHERE id = NEW.id;
    END IF;
  END IF;

  IF v_owner IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.crm_contact_ownership_history h
    WHERE h.contact_id = v_contact_id AND h.new_owner_id = v_owner
  ) THEN
    INSERT INTO public.crm_contact_ownership_history(
      contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
    ) VALUES (v_contact_id, NULL, v_owner, 'assigned',
              'Responsável inicial recebido da caixa WhatsApp', auth.uid());
  END IF;

  IF v_owner IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM v_owner THEN
    UPDATE public.whatsapp_conversations SET assigned_to = v_owner WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_sync_whatsapp_contact_owner ON public.whatsapp_conversations;
CREATE TRIGGER crm_sync_whatsapp_contact_owner
  AFTER INSERT OR UPDATE ON public.whatsapp_conversations
  FOR EACH ROW EXECUTE FUNCTION public.crm_sync_whatsapp_contact_owner();

-- Backfill de canais que possam ter surgido entre a primeira migração CRM e esta etapa.
INSERT INTO public.crm_contact_channels(contact_id, channel, conversation_id, inbox_id, external_id)
SELECT c.id, 'whatsapp', w.id, w.inbox_id, w.id::text
FROM public.whatsapp_conversations w
JOIN public.crm_contacts c
  ON c.organization_id = w.organization_id
 AND c.phone_normalized = NULLIF(regexp_replace(COALESCE(w.contact_phone, ''), '[^0-9]', '', 'g'), '')
WHERE NULLIF(regexp_replace(COALESCE(w.contact_phone, ''), '[^0-9]', '', 'g'), '') IS NOT NULL
ON CONFLICT (conversation_id) DO NOTHING;


-- Impede alteração directa do proprietário pela API do navegador.
-- Só as funções validadas e o sincronizador de conversas podem abrir esta operação.
CREATE OR REPLACE FUNCTION public.crm_protect_contact_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to
     AND COALESCE(current_setting('app.crm_owner_change', true), 'false') <> 'true' THEN
    RAISE EXCEPTION 'A alteração do responsável exige uma operação autorizada de carteira';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_contacts_protect_owner ON public.crm_contacts;
CREATE TRIGGER crm_contacts_protect_owner
  BEFORE UPDATE OF assigned_to ON public.crm_contacts
  FOR EACH ROW EXECUTE FUNCTION public.crm_protect_contact_owner();

-- Novas fichas criadas manualmente ou a partir de uma conversa começam com
-- o histórico da primeira atribuição, sem depender de um prazo de actividade.
CREATE OR REPLACE FUNCTION public.crm_record_initial_owner()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.assigned_to IS NOT NULL THEN
    INSERT INTO public.crm_contact_ownership_history(
      contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
    ) VALUES (
      NEW.id, NULL, NEW.assigned_to, 'assigned',
      'Primeira atribuição da ficha CRM', COALESCE(NEW.created_by, auth.uid())
    );
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_contacts_record_initial_owner ON public.crm_contacts;
CREATE TRIGGER crm_contacts_record_initial_owner
  AFTER INSERT ON public.crm_contacts
  FOR EACH ROW EXECUTE FUNCTION public.crm_record_initial_owner();


-- Se a conta for eliminada directamente em Supabase Auth, libertar a carteira
-- antes de os FKs de assigned_to serem definidos como NULL.
CREATE OR REPLACE FUNCTION public.crm_release_before_user_delete()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.crm_release_seller_contacts_internal(OLD.id, 'Conta de utilizador eliminada');
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS crm_release_before_user_delete ON auth.users;
CREATE TRIGGER crm_release_before_user_delete
  BEFORE DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.crm_release_before_user_delete();

-- ===== 20261214140000_crm_response_sla_bolsao =====
-- NexusPro 2027 · Etapa 4/8
-- Bolsão de atendimento, SLA comercial configurável e claim atómico.
-- O timeout disponibiliza o contacto no bolsão, mas não apaga o proprietário histórico.

CREATE TABLE IF NOT EXISTS public.crm_business_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  timezone TEXT NOT NULL DEFAULT 'Europe/Lisbon',
  response_sla_minutes INTEGER NOT NULL DEFAULT 30 CHECK (response_sla_minutes BETWEEN 1 AND 240),
  scheduler_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  scheduler_last_run_at TIMESTAMPTZ,
  scheduler_last_processed_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);
INSERT INTO public.crm_business_settings(id, timezone, response_sla_minutes)
VALUES (1, 'Europe/Lisbon', 30)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.crm_business_hours (
  weekday SMALLINT PRIMARY KEY CHECK (weekday BETWEEN 1 AND 7),
  is_open BOOLEAN NOT NULL DEFAULT FALSE,
  opens_at TIME NOT NULL DEFAULT '09:00',
  closes_at TIME NOT NULL DEFAULT '18:00',
  CHECK (closes_at > opens_at)
);
INSERT INTO public.crm_business_hours(weekday, is_open, opens_at, closes_at)
SELECT day_number, day_number BETWEEN 1 AND 5, '09:00'::time, '18:00'::time
FROM generate_series(1, 7) AS days(day_number)
ON CONFLICT (weekday) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.crm_business_holidays (
  holiday_date DATE PRIMARY KEY,
  label TEXT NOT NULL,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.crm_response_sla (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL UNIQUE REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE RESTRICT,
  inbox_id UUID NOT NULL REFERENCES public.whatsapp_inboxes(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL,
  owner_user_id UUID,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'pool', 'claimed', 'responded', 'cancelled')),
  started_at TIMESTAMPTZ NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  pooled_at TIMESTAMPTZ,
  claimed_by UUID,
  claimed_at TIMESTAMPTZ,
  first_human_response_at TIMESTAMPTZ,
  last_inbound_message_id UUID REFERENCES public.whatsapp_messages(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_response_sla_due_idx
  ON public.crm_response_sla(status, due_at);
CREATE INDEX IF NOT EXISTS crm_response_sla_pool_idx
  ON public.crm_response_sla(status, pooled_at DESC) WHERE status = 'pool';
CREATE INDEX IF NOT EXISTS crm_response_sla_owner_idx
  ON public.crm_response_sla(owner_user_id, status, due_at);

CREATE TABLE IF NOT EXISTS public.crm_response_sla_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sla_id UUID NOT NULL REFERENCES public.crm_response_sla(id) ON DELETE RESTRICT,
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE RESTRICT,
  conversation_id UUID NOT NULL,
  inbox_id UUID NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'timer_started', 'pooled', 'claimed', 'human_response', 'cancelled', 'reopened'
  )),
  actor_user_id UUID,
  previous_owner_id UUID,
  new_owner_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_response_sla_events_contact_time_idx
  ON public.crm_response_sla_events(contact_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS crm_response_sla_events_sla_time_idx
  ON public.crm_response_sla_events(sla_id, occurred_at DESC);

ALTER TABLE public.crm_business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_business_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_business_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_response_sla ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_response_sla_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_business_settings_read ON public.crm_business_settings;
CREATE POLICY crm_business_settings_read ON public.crm_business_settings
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS crm_business_settings_admin ON public.crm_business_settings;
CREATE POLICY crm_business_settings_admin ON public.crm_business_settings
  FOR ALL TO authenticated USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS crm_business_hours_read ON public.crm_business_hours;
CREATE POLICY crm_business_hours_read ON public.crm_business_hours
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS crm_business_hours_admin ON public.crm_business_hours;
CREATE POLICY crm_business_hours_admin ON public.crm_business_hours
  FOR ALL TO authenticated USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS crm_business_holidays_read ON public.crm_business_holidays;
CREATE POLICY crm_business_holidays_read ON public.crm_business_holidays
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS crm_business_holidays_admin ON public.crm_business_holidays;
CREATE POLICY crm_business_holidays_admin ON public.crm_business_holidays
  FOR ALL TO authenticated USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS crm_response_sla_read ON public.crm_response_sla;
CREATE POLICY crm_response_sla_read ON public.crm_response_sla
  FOR SELECT TO authenticated USING (public.crm_can_access_contact(contact_id, auth.uid()));
DROP POLICY IF EXISTS crm_response_sla_events_read ON public.crm_response_sla_events;
CREATE POLICY crm_response_sla_events_read ON public.crm_response_sla_events
  FOR SELECT TO authenticated USING (public.crm_can_access_contact(contact_id, auth.uid()));

GRANT SELECT ON public.crm_business_settings, public.crm_business_hours, public.crm_business_holidays TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.crm_business_settings, public.crm_business_hours, public.crm_business_holidays TO authenticated;
GRANT SELECT ON public.crm_response_sla, public.crm_response_sla_events TO authenticated;
REVOKE ALL ON public.crm_response_sla, public.crm_response_sla_events FROM anon, PUBLIC;
REVOKE INSERT, UPDATE, DELETE ON public.crm_response_sla, public.crm_response_sla_events FROM authenticated;

CREATE OR REPLACE FUNCTION public.crm_add_business_minutes(_start_at TIMESTAMPTZ, _minutes INTEGER)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_timezone TEXT;
  v_local TIMESTAMP;
  v_day DATE;
  v_weekday INTEGER;
  v_is_open BOOLEAN;
  v_open TIME;
  v_close TIME;
  v_opening TIMESTAMP;
  v_closing TIMESTAMP;
  v_available NUMERIC;
  v_remaining NUMERIC := GREATEST(COALESCE(_minutes, 0), 0);
  v_days_checked INTEGER := 0;
BEGIN
  SELECT timezone INTO v_timezone FROM public.crm_business_settings WHERE id = 1;
  v_timezone := COALESCE(v_timezone, 'Europe/Lisbon');
  v_local := _start_at AT TIME ZONE v_timezone;

  IF v_remaining = 0 THEN RETURN v_local AT TIME ZONE v_timezone; END IF;

  WHILE v_remaining > 0 LOOP
    v_days_checked := v_days_checked + 1;
    IF v_days_checked > 366 THEN
      RAISE EXCEPTION 'Não foi possível calcular o prazo: calendário sem horário comercial disponível';
    END IF;

    v_day := v_local::date;
    v_weekday := EXTRACT(ISODOW FROM v_local)::INTEGER;
    SELECT is_open, opens_at, closes_at
      INTO v_is_open, v_open, v_close
      FROM public.crm_business_hours WHERE weekday = v_weekday;

    IF NOT FOUND OR NOT COALESCE(v_is_open, FALSE)
       OR EXISTS (SELECT 1 FROM public.crm_business_holidays h WHERE h.holiday_date = v_day) THEN
      v_local := (v_day + 1)::TIMESTAMP;
      CONTINUE;
    END IF;

    v_opening := v_day + v_open;
    v_closing := v_day + v_close;
    IF v_local < v_opening THEN v_local := v_opening; END IF;
    IF v_local >= v_closing THEN
      v_local := (v_day + 1)::TIMESTAMP;
      CONTINUE;
    END IF;

    v_available := EXTRACT(EPOCH FROM (v_closing - v_local)) / 60;
    IF v_remaining <= v_available THEN
      v_local := v_local + make_interval(secs => (v_remaining * 60)::DOUBLE PRECISION);
      v_remaining := 0;
    ELSE
      v_remaining := v_remaining - v_available;
      v_local := (v_day + 1)::TIMESTAMP;
    END IF;
  END LOOP;

  RETURN v_local AT TIME ZONE v_timezone;
END;
$$;
REVOKE ALL ON FUNCTION public.crm_add_business_minutes(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_add_business_minutes(TIMESTAMPTZ, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.crm_touch_response_sla()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_id UUID;
  v_owner UUID;
  v_conversation_status TEXT;
  v_sla_id UUID;
  v_sla_status TEXT;
  v_due_at TIMESTAMPTZ;
  v_sla_minutes INTEGER;
  v_previous_owner UUID;
BEGIN
  SELECT cc.contact_id, c.assigned_to, wc.status
    INTO v_contact_id, v_owner, v_conversation_status
    FROM public.crm_contact_channels cc
    JOIN public.crm_contacts c ON c.id = cc.contact_id
    JOIN public.whatsapp_conversations wc ON wc.id = cc.conversation_id
   WHERE cc.conversation_id = NEW.conversation_id
   LIMIT 1;

  IF v_contact_id IS NULL THEN RETURN NEW; END IF;

  IF NEW.direction = 'in' THEN
    IF v_conversation_status <> 'open' THEN RETURN NEW; END IF;

    SELECT id, status INTO v_sla_id, v_sla_status
      FROM public.crm_response_sla
     WHERE conversation_id = NEW.conversation_id
     FOR UPDATE;

    IF NOT FOUND OR v_sla_status IN ('responded', 'cancelled') THEN
      SELECT response_sla_minutes INTO v_sla_minutes
        FROM public.crm_business_settings WHERE id = 1;
      v_due_at := public.crm_add_business_minutes(NEW.created_at, COALESCE(v_sla_minutes, 30));

      INSERT INTO public.crm_response_sla(
        conversation_id, contact_id, inbox_id, organization_id, owner_user_id,
        status, started_at, due_at, last_inbound_message_id, first_human_response_at,
        pooled_at, claimed_by, claimed_at
      ) VALUES (
        NEW.conversation_id, v_contact_id, NEW.inbox_id, NEW.organization_id, v_owner,
        'waiting', NEW.created_at, v_due_at, NEW.id, NULL, NULL, NULL, NULL
      )
      ON CONFLICT (conversation_id) DO UPDATE SET
        contact_id = EXCLUDED.contact_id,
        inbox_id = EXCLUDED.inbox_id,
        organization_id = EXCLUDED.organization_id,
        owner_user_id = EXCLUDED.owner_user_id,
        status = 'waiting',
        started_at = EXCLUDED.started_at,
        due_at = EXCLUDED.due_at,
        last_inbound_message_id = EXCLUDED.last_inbound_message_id,
        first_human_response_at = NULL,
        pooled_at = NULL,
        claimed_by = NULL,
        claimed_at = NULL,
        updated_at = NOW()
      RETURNING id INTO v_sla_id;

      INSERT INTO public.crm_response_sla_events(
        sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id,
        previous_owner_id, new_owner_id, details, occurred_at
      ) VALUES (
        v_sla_id, v_contact_id, NEW.conversation_id, NEW.inbox_id, 'timer_started', NULL,
        NULL, v_owner, jsonb_build_object('due_at', v_due_at, 'minutes', COALESCE(v_sla_minutes, 30)),
        NEW.created_at
      );
    END IF;

  ELSIF NEW.direction = 'out' AND NEW.sent_by IS NOT NULL THEN
    SELECT id, contact_id, status, due_at, owner_user_id
      INTO v_sla_id, v_contact_id, v_sla_status, v_due_at, v_previous_owner
      FROM public.crm_response_sla
     WHERE conversation_id = NEW.conversation_id
       AND status IN ('waiting', 'pool', 'claimed')
     FOR UPDATE;

    IF FOUND THEN
      -- Se a resposta chegou depois do limite, regista primeiro a entrada no bolsão.
      IF v_sla_status IN ('waiting', 'claimed') AND v_due_at <= NEW.created_at THEN
        UPDATE public.crm_response_sla
           SET status = 'pool', pooled_at = COALESCE(pooled_at, v_due_at), updated_at = NOW()
         WHERE id = v_sla_id;
        INSERT INTO public.crm_response_sla_events(
          sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id,
          previous_owner_id, new_owner_id, details, occurred_at
        ) VALUES (
          v_sla_id, v_contact_id, NEW.conversation_id, NEW.inbox_id, 'pooled', NULL,
          v_previous_owner, v_previous_owner,
          jsonb_build_object('reason', 'Prazo de resposta humana ultrapassado', 'due_at', v_due_at),
          v_due_at
        );
      END IF;

      UPDATE public.crm_response_sla
         SET status = 'responded',
             first_human_response_at = COALESCE(first_human_response_at, NEW.created_at),
             updated_at = NOW()
       WHERE id = v_sla_id;

      INSERT INTO public.crm_response_sla_events(
        sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id,
        previous_owner_id, new_owner_id, details, occurred_at
      ) VALUES (
        v_sla_id, v_contact_id, NEW.conversation_id, NEW.inbox_id, 'human_response', NEW.sent_by,
        v_previous_owner, v_previous_owner, jsonb_build_object('message_id', NEW.id), NEW.created_at
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_touch_response_sla ON public.whatsapp_messages;
CREATE TRIGGER crm_touch_response_sla
  AFTER INSERT ON public.whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION public.crm_touch_response_sla();

-- O bot e mensagens automáticas não têm sent_by. Apenas mensagens enviadas por
-- uma sessão humana autenticada podem encerrar o relógio do SLA.
CREATE OR REPLACE FUNCTION public.crm_guard_human_whatsapp_owner()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_id UUID;
  v_owner UUID;
  v_sender_is_seller BOOLEAN;
  v_sender_is_admin BOOLEAN;
  v_sender_can_send BOOLEAN;
  v_rows INTEGER := 0;
BEGIN
  IF NEW.direction <> 'out' OR NEW.sent_by IS NULL THEN RETURN NEW; END IF;

  SELECT cc.contact_id, c.assigned_to
    INTO v_contact_id, v_owner
    FROM public.crm_contact_channels cc
    JOIN public.crm_contacts c ON c.id = cc.contact_id
   WHERE cc.conversation_id = NEW.conversation_id
   LIMIT 1;

  IF v_contact_id IS NULL THEN RETURN NEW; END IF;

  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.sent_by AND role::text = 'seller')
         AND EXISTS (SELECT 1 FROM public.seller_assignments WHERE user_id = NEW.sent_by)
    INTO v_sender_is_seller;
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.sent_by AND role::text = 'admin')
    INTO v_sender_is_admin;
  SELECT EXISTS (
    SELECT 1 FROM public.whatsapp_inbox_permissions p
    JOIN public.crm_contact_channels cc ON cc.inbox_id = p.inbox_id
    WHERE cc.conversation_id = NEW.conversation_id
      AND p.user_id = NEW.sent_by AND p.can_send IS DISTINCT FROM FALSE
  ) INTO v_sender_can_send;

  IF v_owner IS NULL AND v_sender_is_seller THEN
    PERFORM set_config('app.crm_owner_change', 'true', true);
    UPDATE public.crm_contacts SET assigned_to = NEW.sent_by WHERE id = v_contact_id AND assigned_to IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM set_config('app.crm_owner_change', 'false', true);
    IF v_rows > 0 THEN
      INSERT INTO public.crm_contact_ownership_history(
        contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
      ) VALUES (v_contact_id, NULL, NEW.sent_by, 'assigned', 'Primeira resposta humana no WhatsApp', NEW.sent_by);
      UPDATE public.whatsapp_conversations SET assigned_to = NEW.sent_by WHERE id = NEW.conversation_id;
      v_owner := NEW.sent_by;
    ELSE
      SELECT assigned_to INTO v_owner FROM public.crm_contacts WHERE id = v_contact_id;
    END IF;
  END IF;

  IF v_owner IS NOT NULL AND v_owner <> NEW.sent_by AND NOT v_sender_is_admin THEN
    RAISE EXCEPTION 'Este contacto pertence a outro vendedor. Reclame o lead no bolsão ou solicite uma transferência autorizada.';
  END IF;

  IF NOT v_sender_is_admin AND NOT COALESCE(v_sender_can_send, FALSE) THEN
    RAISE EXCEPTION 'O utilizador não tem permissão de envio nesta caixa WhatsApp.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_guard_human_whatsapp_owner ON public.whatsapp_messages;
CREATE TRIGGER crm_guard_human_whatsapp_owner
  BEFORE INSERT ON public.whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION public.crm_guard_human_whatsapp_owner();

CREATE OR REPLACE FUNCTION public.crm_claim_bolsao_contact(_sla_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sla public.crm_response_sla%ROWTYPE;
  v_previous UUID;
  v_sla_minutes INTEGER;
  v_new_due TIMESTAMPTZ;
  v_conversation_status TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão inválida'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles r
    JOIN public.seller_assignments sa ON sa.user_id = r.user_id
    WHERE r.user_id = auth.uid() AND r.role::text = 'seller'
  ) THEN
    RAISE EXCEPTION 'Apenas vendedores activos podem assumir leads do bolsão';
  END IF;

  SELECT * INTO v_sla
    FROM public.crm_response_sla
   WHERE id = _sla_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead não encontrado no bolsão'; END IF;
  IF v_sla.status IN ('waiting', 'claimed') AND v_sla.due_at <= NOW() THEN
    IF EXISTS (
      SELECT 1 FROM public.whatsapp_messages m
       WHERE m.conversation_id = v_sla.conversation_id
         AND m.direction = 'out' AND m.sent_by IS NOT NULL
         AND m.created_at >= v_sla.started_at
    ) THEN
      RAISE EXCEPTION 'Este lead já recebeu uma resposta humana';
    END IF;
    UPDATE public.crm_response_sla
       SET status = 'pool', pooled_at = COALESCE(pooled_at, NOW()), updated_at = NOW()
     WHERE id = _sla_id;
    INSERT INTO public.crm_response_sla_events(
      sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id,
      previous_owner_id, new_owner_id, details
    ) VALUES (
      _sla_id, v_sla.contact_id, v_sla.conversation_id, v_sla.inbox_id, 'pooled', NULL,
      v_sla.owner_user_id, v_sla.owner_user_id,
      jsonb_build_object('reason', 'Prazo de resposta humana ultrapassado', 'due_at', v_sla.due_at)
    );
    v_sla.status := 'pool';
  END IF;
  IF v_sla.status <> 'pool' THEN RAISE EXCEPTION 'Este lead ainda não está disponível no bolsão'; END IF;
  IF NOT public.app_can_read_inbox(auth.uid(), v_sla.inbox_id) THEN
    RAISE EXCEPTION 'Sem permissão para atender esta caixa WhatsApp';
  END IF;

  SELECT status INTO v_conversation_status FROM public.whatsapp_conversations WHERE id = v_sla.conversation_id;
  IF v_conversation_status <> 'open' THEN RAISE EXCEPTION 'A conversa já está fechada'; END IF;

  SELECT assigned_to INTO v_previous
    FROM public.crm_contacts WHERE id = v_sla.contact_id FOR UPDATE;

  SELECT response_sla_minutes INTO v_sla_minutes FROM public.crm_business_settings WHERE id = 1;
  v_new_due := public.crm_add_business_minutes(NOW(), COALESCE(v_sla_minutes, 30));

  PERFORM set_config('app.crm_owner_change', 'true', true);
  UPDATE public.crm_contacts SET assigned_to = auth.uid() WHERE id = v_sla.contact_id;
  PERFORM set_config('app.crm_owner_change', 'false', true);

  IF v_previous IS DISTINCT FROM auth.uid() THEN
    INSERT INTO public.crm_contact_ownership_history(
      contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
    ) VALUES (
      v_sla.contact_id, v_previous, auth.uid(),
      CASE WHEN v_previous IS NULL THEN 'assigned' ELSE 'transferred' END,
      'Lead recuperado do bolsão de atendimento', auth.uid()
    );
  END IF;

  UPDATE public.whatsapp_conversations SET assigned_to = auth.uid()
   WHERE id = v_sla.conversation_id;

  UPDATE public.crm_response_sla
     SET owner_user_id = auth.uid(), status = 'claimed',
         claimed_by = auth.uid(), claimed_at = NOW(),
         started_at = NOW(), due_at = v_new_due,
         first_human_response_at = NULL, updated_at = NOW()
   WHERE id = _sla_id;

  INSERT INTO public.crm_response_sla_events(
    sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id,
    previous_owner_id, new_owner_id, details
  ) VALUES (
    _sla_id, v_sla.contact_id, v_sla.conversation_id, v_sla.inbox_id, 'claimed', auth.uid(),
    v_previous, auth.uid(), jsonb_build_object('new_due_at', v_new_due)
  );

  INSERT INTO public.crm_timeline_events(
    contact_id, event_type, summary, details, channel, actor_user_id
  ) VALUES (
    v_sla.contact_id, 'contact.recovered', 'Lead recuperado do bolsão',
    jsonb_build_object('previous_owner', v_previous, 'new_owner', auth.uid(), 'sla_id', _sla_id),
    'whatsapp', auth.uid()
  );

  RETURN jsonb_build_object('ok', true, 'sla_id', _sla_id, 'contact_id', v_sla.contact_id,
                            'new_owner_id', auth.uid(), 'due_at', v_new_due);
END;
$$;

REVOKE ALL ON FUNCTION public.crm_claim_bolsao_contact(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_claim_bolsao_contact(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.crm_process_response_sla()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
  v_count INTEGER := 0;
  v_response_actor UUID;
  v_response_at TIMESTAMPTZ;
BEGIN
  FOR v_row IN
    SELECT s.id, s.contact_id, s.conversation_id, s.inbox_id, s.owner_user_id, s.started_at, s.due_at
      FROM public.crm_response_sla s
     WHERE s.status IN ('waiting', 'claimed') AND s.due_at <= NOW()
     ORDER BY s.due_at
     LIMIT 250
     FOR UPDATE SKIP LOCKED
  LOOP
    SELECT m.sent_by, m.created_at INTO v_response_actor, v_response_at
      FROM public.whatsapp_messages m
     WHERE m.conversation_id = v_row.conversation_id
       AND m.direction = 'out'
       AND m.sent_by IS NOT NULL
       AND m.created_at >= v_row.started_at
     ORDER BY m.created_at
     LIMIT 1;

    IF FOUND THEN
      UPDATE public.crm_response_sla
         SET status = 'responded',
             first_human_response_at = COALESCE(first_human_response_at, v_response_at),
             updated_at = NOW()
       WHERE id = v_row.id;

      INSERT INTO public.crm_response_sla_events(
        sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id,
        previous_owner_id, new_owner_id, details, occurred_at
      ) VALUES (
        v_row.id, v_row.contact_id, v_row.conversation_id, v_row.inbox_id, 'human_response', v_response_actor,
        v_row.owner_user_id, v_row.owner_user_id, jsonb_build_object('detected_by_sla_sweep', true), v_response_at
      );
    ELSE
      UPDATE public.crm_response_sla
         SET status = 'pool', pooled_at = COALESCE(pooled_at, NOW()), updated_at = NOW()
       WHERE id = v_row.id;

      INSERT INTO public.crm_response_sla_events(
        sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id,
        previous_owner_id, new_owner_id, details
      ) VALUES (
        v_row.id, v_row.contact_id, v_row.conversation_id, v_row.inbox_id, 'pooled', NULL,
        v_row.owner_user_id, v_row.owner_user_id,
        jsonb_build_object('reason', 'Sem resposta humana dentro do SLA comercial', 'due_at', v_row.due_at)
      );
      v_count := v_count + 1;
    END IF;
  END LOOP;

  UPDATE public.crm_business_settings
     SET scheduler_last_run_at = NOW(),
         scheduler_last_processed_count = v_count,
         updated_at = NOW()
   WHERE id = 1;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.crm_process_response_sla() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_process_response_sla() TO service_role;

CREATE OR REPLACE FUNCTION public.crm_cancel_response_sla_on_close()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF NEW.status IN ('closed', 'archived') AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE public.crm_response_sla
       SET status = 'cancelled', updated_at = NOW()
     WHERE conversation_id = NEW.id
       AND status IN ('waiting', 'claimed', 'pool')
    RETURNING id, contact_id, inbox_id INTO v_row;

    IF FOUND THEN
      INSERT INTO public.crm_response_sla_events(
        sla_id, contact_id, conversation_id, inbox_id, event_type, actor_user_id, details
      ) VALUES (
        v_row.id, v_row.contact_id, NEW.id, v_row.inbox_id, 'cancelled', auth.uid(),
        jsonb_build_object('conversation_status', NEW.status)
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_cancel_response_sla_on_close ON public.whatsapp_conversations;
CREATE TRIGGER crm_cancel_response_sla_on_close
  AFTER UPDATE OF status ON public.whatsapp_conversations
  FOR EACH ROW EXECUTE FUNCTION public.crm_cancel_response_sla_on_close();

-- Cron PostgreSQL: varre os SLAs vencidos a cada minuto. Se pg_cron não estiver
-- instalado/activo no servidor, a migration não falha e deixa aviso explícito.
DO $$
DECLARE
  v_job RECORD;
BEGIN
  BEGIN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron indisponível: activar a extensão ou agendar crm_process_response_sla() externamente.';
  END;

  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR v_job IN SELECT jobid FROM cron.job WHERE jobname = 'crm-response-sla-every-minute' LOOP
      PERFORM cron.unschedule(v_job.jobid);
    END LOOP;
    PERFORM cron.schedule(
      'crm-response-sla-every-minute',
      '* * * * *',
      'SELECT public.crm_process_response_sla();'
    );
    UPDATE public.crm_business_settings SET scheduler_enabled = TRUE, updated_at = NOW() WHERE id = 1;
  ELSE
    UPDATE public.crm_business_settings SET scheduler_enabled = FALSE, updated_at = NOW() WHERE id = 1;
    RAISE NOTICE 'Cron não foi configurado; crm_process_response_sla() precisa de agendamento externo.';
  END IF;
EXCEPTION WHEN OTHERS THEN
  UPDATE public.crm_business_settings SET scheduler_enabled = FALSE, updated_at = NOW() WHERE id = 1;
  RAISE NOTICE 'Não foi possível configurar pg_cron: %', SQLERRM;
END;
$$;


CREATE OR REPLACE FUNCTION public.crm_validate_business_timezone()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION 'Fuso horário inválido: %', NEW.timezone;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_validate_business_timezone ON public.crm_business_settings;
CREATE TRIGGER crm_validate_business_timezone
  BEFORE INSERT OR UPDATE OF timezone ON public.crm_business_settings
  FOR EACH ROW EXECUTE FUNCTION public.crm_validate_business_timezone();


-- Autorização e reserva atómica do proprietário ANTES de enviar para o provider.
-- A função só pode ser chamada pela Edge Function com service role.
CREATE OR REPLACE FUNCTION public.crm_authorize_whatsapp_send(
  _conversation_id UUID,
  _actor_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_id UUID;
  v_inbox_id UUID;
  v_owner UUID;
  v_is_admin BOOLEAN;
  v_is_seller BOOLEAN;
  v_rows INTEGER := 0;
BEGIN
  IF _actor_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Utilizador não autenticado');
  END IF;

  SELECT cc.contact_id, c.assigned_to, wc.inbox_id
    INTO v_contact_id, v_owner, v_inbox_id
    FROM public.crm_contact_channels cc
    JOIN public.crm_contacts c ON c.id = cc.contact_id
    JOIN public.whatsapp_conversations wc ON wc.id = cc.conversation_id
   WHERE cc.conversation_id = _conversation_id
   FOR UPDATE OF c;

  IF v_contact_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'linked', false);
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _actor_user_id AND role::text = 'admin')
    INTO v_is_admin;
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _actor_user_id AND role::text = 'seller')
         AND EXISTS (SELECT 1 FROM public.seller_assignments WHERE user_id = _actor_user_id)
    INTO v_is_seller;

  IF NOT v_is_admin AND NOT v_is_seller THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Só vendedores autorizados ou administradores podem enviar mensagens pelo CRM');
  END IF;
  IF NOT v_is_admin AND NOT public.app_can_read_inbox(_actor_user_id, v_inbox_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sem permissão para atender esta caixa');
  END IF;

  IF v_owner IS NULL AND v_is_seller THEN
    PERFORM set_config('app.crm_owner_change', 'true', true);
    UPDATE public.crm_contacts SET assigned_to = _actor_user_id
     WHERE id = v_contact_id AND assigned_to IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM set_config('app.crm_owner_change', 'false', true);

    IF v_rows > 0 THEN
      INSERT INTO public.crm_contact_ownership_history(
        contact_id, previous_owner_id, new_owner_id, action, reason, actor_user_id
      ) VALUES (v_contact_id, NULL, _actor_user_id, 'assigned',
                'Primeiro envio humano pela caixa WhatsApp', _actor_user_id);
      UPDATE public.whatsapp_conversations SET assigned_to = _actor_user_id WHERE id = _conversation_id;
      v_owner := _actor_user_id;
    ELSE
      SELECT assigned_to INTO v_owner FROM public.crm_contacts WHERE id = v_contact_id;
    END IF;
  END IF;

  IF v_owner IS NOT NULL AND v_owner <> _actor_user_id AND NOT v_is_admin THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Este contacto pertence a outro vendedor. Assuma o lead no bolsão antes de enviar.');
  END IF;

  RETURN jsonb_build_object('ok', true, 'linked', true, 'owner_id', v_owner);
END;
$$;
REVOKE ALL ON FUNCTION public.crm_authorize_whatsapp_send(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_authorize_whatsapp_send(UUID, UUID) TO service_role;


-- Mantém o proprietário da fila sincronizado com a ficha canónica em transferências,
-- claims e libertações por desactivação.
CREATE OR REPLACE FUNCTION public.crm_sync_sla_owner()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
    UPDATE public.crm_response_sla
       SET owner_user_id = NEW.assigned_to, updated_at = NOW()
     WHERE contact_id = NEW.id
       AND status IN ('waiting', 'pool', 'claimed');
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_sync_sla_owner ON public.crm_contacts;
CREATE TRIGGER crm_sync_sla_owner
  AFTER UPDATE OF assigned_to ON public.crm_contacts
  FOR EACH ROW EXECUTE FUNCTION public.crm_sync_sla_owner();


CREATE OR REPLACE FUNCTION public.crm_validate_business_hours()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.crm_business_hours WHERE is_open = TRUE) THEN
    RAISE EXCEPTION 'O calendário comercial precisa de pelo menos um dia aberto';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_validate_business_hours ON public.crm_business_hours;
CREATE CONSTRAINT TRIGGER crm_validate_business_hours
  AFTER INSERT OR UPDATE OR DELETE ON public.crm_business_hours
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.crm_validate_business_hours();

-- ===== 20261215160000_crm_cnpj_qualification =====
-- CRM: dados da Receita Federal (CNPJ) e score de qualificação na ficha do cliente. Aditiva.
ALTER TABLE public.crm_contacts
  ADD COLUMN IF NOT EXISTS cnpj text,
  ADD COLUMN IF NOT EXISTS cnpj_razao_social text,
  ADD COLUMN IF NOT EXISTS cnpj_situacao text,
  ADD COLUMN IF NOT EXISTS cnpj_abertura date,
  ADD COLUMN IF NOT EXISTS cnpj_porte text,
  ADD COLUMN IF NOT EXISTS cnpj_capital numeric,
  ADD COLUMN IF NOT EXISTS cnpj_consultado_em timestamptz,
  ADD COLUMN IF NOT EXISTS qualification_score smallint;
CREATE INDEX IF NOT EXISTS crm_contacts_cnpj_idx ON public.crm_contacts (cnpj) WHERE cnpj IS NOT NULL;

