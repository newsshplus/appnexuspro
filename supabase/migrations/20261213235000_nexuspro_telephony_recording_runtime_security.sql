ALTER TABLE public.nexuspro_telephony_call_sessions
  ADD COLUMN IF NOT EXISTS whatsapp_conversation_id UUID
  REFERENCES public.whatsapp_conversations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS nexuspro_telephony_calls_whatsapp_conversation_idx
  ON public.nexuspro_telephony_call_sessions(assigned_user_id, whatsapp_conversation_id, started_at DESC)
  WHERE whatsapp_conversation_id IS NOT NULL;

ALTER TABLE public.nexuspro_telephony_recording_consents
  ADD COLUMN IF NOT EXISTS caller_method TEXT CHECK (caller_method IS NULL OR caller_method IN ('verbal', 'written'));
ALTER TABLE public.nexuspro_telephony_recording_consents
  ADD COLUMN IF NOT EXISTS callee_method TEXT CHECK (callee_method IS NULL OR callee_method IN ('verbal', 'written'));

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_recording_access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recording_id UUID NOT NULL REFERENCES public.nexuspro_telephony_recordings(id) ON DELETE CASCADE,
  grantee_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL CHECK (char_length(BTRIM(reason)) >= 15),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS nexuspro_telephony_recording_grants_active_idx
  ON public.nexuspro_telephony_recording_access_grants(recording_id, grantee_user_id, expires_at)
  WHERE revoked_at IS NULL;
ALTER TABLE public.nexuspro_telephony_recording_access_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nexuspro_telephony_recording_access_grants FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.nexuspro_telephony_recording_access_grants TO service_role;

REVOKE ALL ON public.nexuspro_telephony_recording_consents,
  public.nexuspro_telephony_recordings,
  public.nexuspro_telephony_call_summaries
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.nexuspro_telephony_recording_consents,
  public.nexuspro_telephony_recordings,
  public.nexuspro_telephony_call_summaries TO authenticated;
GRANT ALL ON public.nexuspro_telephony_recording_consents,
  public.nexuspro_telephony_recordings,
  public.nexuspro_telephony_call_summaries TO service_role;

CREATE OR REPLACE FUNCTION public.nexuspro_telephony_can_access_recording(_recording_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $nexus_fn$
  SELECT EXISTS (
    SELECT 1 FROM public.nexuspro_telephony_recordings r
    WHERE r.id = _recording_id AND r.assigned_user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.nexuspro_telephony_recordings r
    JOIN public.nexuspro_telephony_recording_access_grants g ON g.recording_id = r.id
    WHERE r.id = _recording_id AND r.status = 'available' AND r.retention_until > NOW()
      AND g.grantee_user_id = auth.uid() AND g.revoked_at IS NULL AND g.expires_at > NOW()
  );
$nexus_fn$;
REVOKE ALL ON FUNCTION public.nexuspro_telephony_can_access_recording(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nexuspro_telephony_can_access_recording(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.nexuspro_telephony_can_access_call(_call_session_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $nexus_fn$
  SELECT EXISTS (
    SELECT 1 FROM public.nexuspro_telephony_call_sessions c
    WHERE c.id = _call_session_id AND c.assigned_user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.nexuspro_telephony_recordings r
    JOIN public.nexuspro_telephony_recording_access_grants g ON g.recording_id = r.id
    WHERE r.call_session_id = _call_session_id AND r.status = 'available' AND r.retention_until > NOW()
      AND g.grantee_user_id = auth.uid() AND g.revoked_at IS NULL AND g.expires_at > NOW()
  );
$nexus_fn$;
REVOKE ALL ON FUNCTION public.nexuspro_telephony_can_access_call(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nexuspro_telephony_can_access_call(UUID) TO authenticated;

DROP POLICY IF EXISTS nexuspro_telephony_recordings_grant_read ON public.nexuspro_telephony_recordings;
CREATE POLICY nexuspro_telephony_recordings_grant_read
  ON public.nexuspro_telephony_recordings FOR SELECT TO authenticated
  USING (public.nexuspro_telephony_can_access_recording(id));
DROP POLICY IF EXISTS nexuspro_telephony_call_sessions_grant_read ON public.nexuspro_telephony_call_sessions;
CREATE POLICY nexuspro_telephony_call_sessions_grant_read
  ON public.nexuspro_telephony_call_sessions FOR SELECT TO authenticated
  USING (public.nexuspro_telephony_can_access_call(id));

DROP POLICY IF EXISTS nexuspro_telephony_recordings_private_scope ON public.nexuspro_telephony_recordings;
CREATE POLICY nexuspro_telephony_recordings_private_scope
  ON public.nexuspro_telephony_recordings AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.nexuspro_telephony_can_access_recording(id));
DROP POLICY IF EXISTS nexuspro_telephony_call_sessions_private_scope ON public.nexuspro_telephony_call_sessions;
CREATE POLICY nexuspro_telephony_call_sessions_private_scope
  ON public.nexuspro_telephony_call_sessions AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.nexuspro_telephony_can_access_call(id));

DROP POLICY IF EXISTS nexuspro_telephony_consents_owner_scope ON public.nexuspro_telephony_recording_consents;
CREATE POLICY nexuspro_telephony_consents_owner_scope
  ON public.nexuspro_telephony_recording_consents AS RESTRICTIVE FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid());
DROP POLICY IF EXISTS nexuspro_telephony_summaries_owner_scope ON public.nexuspro_telephony_call_summaries;
CREATE POLICY nexuspro_telephony_summaries_owner_scope
  ON public.nexuspro_telephony_call_summaries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid());

DROP POLICY IF EXISTS nexuspro_telephony_recording_policy_status_read ON public.nexuspro_telephony_recording_policy;
CREATE POLICY nexuspro_telephony_recording_policy_status_read
  ON public.nexuspro_telephony_recording_policy FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS nexuspro_private_call_recordings_block_direct_access ON storage.objects;
CREATE POLICY nexuspro_private_call_recordings_block_direct_access
  ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'nexuspro-private-call-recordings')
  WITH CHECK (bucket_id <> 'nexuspro-private-call-recordings');

CREATE OR REPLACE FUNCTION public.nexuspro_telephony_recording_consent_timing_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $nexus_fn$
DECLARE
  v_caller_confirmed_at TIMESTAMPTZ;
  v_callee_confirmed_at TIMESTAMPTZ;
  v_caller_method TEXT;
  v_callee_method TEXT;
  v_call_status TEXT;
  v_call_ended_at TIMESTAMPTZ;
BEGIN
  IF NEW.status = 'available' THEN
    SELECT caller_confirmed_at, callee_confirmed_at, caller_method, callee_method
      INTO v_caller_confirmed_at, v_callee_confirmed_at, v_caller_method, v_callee_method
    FROM public.nexuspro_telephony_recording_consents
    WHERE call_session_id = NEW.call_session_id AND caller_status = 'granted'
      AND callee_status = 'granted' AND withdrawn_at IS NULL AND notice_presented_at IS NOT NULL;
    IF NOT FOUND OR v_caller_confirmed_at IS NULL OR v_callee_confirmed_at IS NULL
      OR v_caller_method IS NULL OR v_callee_method IS NULL
      OR v_caller_confirmed_at > NEW.uploaded_at OR v_callee_confirmed_at > NEW.uploaded_at THEN
      RAISE EXCEPTION 'O consentimento bilateral tem de anteceder o upload da gravação';
    END IF;
    SELECT status, ended_at INTO v_call_status, v_call_ended_at
    FROM public.nexuspro_telephony_call_sessions WHERE id = NEW.call_session_id;
    IF v_call_status <> 'completed' OR v_call_ended_at IS NULL THEN
      RAISE EXCEPTION 'A gravação só pode ser disponibilizada depois de a chamada terminar';
    END IF;
    IF v_caller_confirmed_at > v_call_ended_at OR v_callee_confirmed_at > v_call_ended_at THEN
      RAISE EXCEPTION 'O consentimento bilateral tem de anteceder o fim da chamada';
    END IF;
    IF NEW.file_size_bytes > 104857600 THEN RAISE EXCEPTION 'A gravação excede o limite de 100 MB'; END IF;
  END IF;
  RETURN NEW;
END;
$nexus_fn$;
REVOKE ALL ON FUNCTION public.nexuspro_telephony_recording_consent_timing_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS nexuspro_telephony_recording_consent_timing_guard ON public.nexuspro_telephony_recordings;
CREATE TRIGGER nexuspro_telephony_recording_consent_timing_guard
  BEFORE INSERT OR UPDATE OF status, uploaded_at, call_session_id
  ON public.nexuspro_telephony_recordings FOR EACH ROW
  EXECUTE FUNCTION public.nexuspro_telephony_recording_consent_timing_guard();

COMMENT ON TABLE public.nexuspro_telephony_recording_access_grants IS
  'Acesso excepcional temporário a gravações, com motivo, destinatário, expiração e auditoria.';

CREATE OR REPLACE FUNCTION public.nexuspro_telephony_purge_summary_on_consent_change()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $nexus_fn$
BEGIN
  IF NEW.withdrawn_at IS NOT NULL OR NEW.caller_status <> 'granted' OR NEW.callee_status <> 'granted' THEN
    DELETE FROM public.nexuspro_telephony_call_summaries
    WHERE call_session_id = NEW.call_session_id;
  END IF;
  RETURN NEW;
END;
$nexus_fn$;
REVOKE ALL ON FUNCTION public.nexuspro_telephony_purge_summary_on_consent_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS nexuspro_telephony_purge_summary_on_consent_change ON public.nexuspro_telephony_recording_consents;
CREATE TRIGGER nexuspro_telephony_purge_summary_on_consent_change
  AFTER UPDATE OF caller_status, callee_status, withdrawn_at
  ON public.nexuspro_telephony_recording_consents
  FOR EACH ROW EXECUTE FUNCTION public.nexuspro_telephony_purge_summary_on_consent_change();

CREATE OR REPLACE FUNCTION public.nexuspro_telephony_summary_consent_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $nexus_fn$
DECLARE
  v_call_status TEXT;
  v_call_ended_at TIMESTAMPTZ;
  v_call_owner UUID;
  v_consent_owner UUID;
  v_caller_status TEXT;
  v_callee_status TEXT;
  v_notice_version TEXT;
  v_notice_presented_at TIMESTAMPTZ;
  v_caller_confirmed_at TIMESTAMPTZ;
  v_callee_confirmed_at TIMESTAMPTZ;
  v_caller_method TEXT;
  v_callee_method TEXT;
  v_withdrawn_at TIMESTAMPTZ;
  v_policy_enabled BOOLEAN;
  v_policy_notice_version TEXT;
BEGIN
  SELECT c.status, c.ended_at, c.assigned_user_id,
         rc.assigned_user_id, rc.caller_status, rc.callee_status, rc.notice_version,
         rc.notice_presented_at, rc.caller_confirmed_at, rc.callee_confirmed_at,
         rc.caller_method, rc.callee_method, rc.withdrawn_at,
         p.enabled, p.notice_version
    INTO v_call_status, v_call_ended_at, v_call_owner,
         v_consent_owner, v_caller_status, v_callee_status, v_notice_version,
         v_notice_presented_at, v_caller_confirmed_at, v_callee_confirmed_at,
         v_caller_method, v_callee_method, v_withdrawn_at,
         v_policy_enabled, v_policy_notice_version
  FROM public.nexuspro_telephony_call_sessions c
  JOIN public.nexuspro_telephony_recording_consents rc ON rc.call_session_id = c.id
  JOIN public.nexuspro_telephony_recording_policy p ON p.id = TRUE
  WHERE c.id = NEW.call_session_id;

  IF NOT FOUND OR v_call_status <> 'completed' OR v_call_ended_at IS NULL
     OR v_call_owner <> NEW.assigned_user_id OR v_consent_owner <> NEW.assigned_user_id
     OR v_policy_enabled IS DISTINCT FROM TRUE
     OR v_caller_status <> 'granted' OR v_callee_status <> 'granted'
     OR v_withdrawn_at IS NOT NULL OR v_notice_presented_at IS NULL
     OR v_notice_version IS DISTINCT FROM v_policy_notice_version
     OR v_caller_confirmed_at IS NULL OR v_callee_confirmed_at IS NULL
     OR v_caller_method IS NULL OR v_callee_method IS NULL
     OR v_caller_confirmed_at > v_call_ended_at OR v_callee_confirmed_at > v_call_ended_at THEN
    RAISE EXCEPTION 'Resumo bloqueado: não existe consentimento bilateral válido para esta chamada';
  END IF;
  RETURN NEW;
END;
$nexus_fn$;
REVOKE ALL ON FUNCTION public.nexuspro_telephony_summary_consent_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS nexuspro_telephony_summary_consent_guard ON public.nexuspro_telephony_call_summaries;
CREATE TRIGGER nexuspro_telephony_summary_consent_guard
  BEFORE INSERT OR UPDATE OF call_session_id, assigned_user_id, summary_text, key_points, follow_up_items
  ON public.nexuspro_telephony_call_summaries
  FOR EACH ROW EXECUTE FUNCTION public.nexuspro_telephony_summary_consent_guard();
