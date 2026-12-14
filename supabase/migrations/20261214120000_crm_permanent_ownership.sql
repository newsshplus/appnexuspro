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
