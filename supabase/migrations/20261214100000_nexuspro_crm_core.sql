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
CREATE UNIQUE INDEX IF NOT EXISTS crm_contacts_org_email_unique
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
