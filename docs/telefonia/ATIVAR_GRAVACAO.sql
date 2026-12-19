-- Ativa gravação + análise de chamadas SIP (executar no SQL Editor do Supabase)
ALTER TABLE public.nexuspro_telephony_call_summaries ADD COLUMN IF NOT EXISTS analysis jsonb;
ALTER TABLE public.nexuspro_telephony_call_summaries ADD COLUMN IF NOT EXISTS transcript_text text;
INSERT INTO public.nexuspro_telephony_recording_policy (id, enabled, retention_days, notice_version)
VALUES (TRUE, TRUE, 365, 'aviso-empresa-v1')
ON CONFLICT (id) DO UPDATE SET enabled = TRUE, retention_days = 365, notice_version = 'aviso-empresa-v1', updated_at = NOW();
NOTIFY pgrst, 'reload schema';

-- Administradores podem ouvir e ver resumos de todas as chamadas (qualidade). Cada acesso fica em auditoria.
CREATE OR REPLACE FUNCTION public.nexuspro_telephony_can_access_recording(_recording_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $nexus_fn$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin')
  OR EXISTS (SELECT 1 FROM public.nexuspro_telephony_recordings r WHERE r.id = _recording_id AND r.assigned_user_id = auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.nexuspro_telephony_recordings r
    JOIN public.nexuspro_telephony_recording_access_grants g ON g.recording_id = r.id
    WHERE r.id = _recording_id AND r.status = 'available' AND r.retention_until > NOW()
      AND g.grantee_user_id = auth.uid() AND g.revoked_at IS NULL AND g.expires_at > NOW()
  );
$nexus_fn$;
CREATE OR REPLACE FUNCTION public.nexuspro_telephony_can_access_call(_call_session_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $nexus_fn$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin')
  OR EXISTS (SELECT 1 FROM public.nexuspro_telephony_call_sessions c WHERE c.id = _call_session_id AND c.assigned_user_id = auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.nexuspro_telephony_recordings r
    JOIN public.nexuspro_telephony_recording_access_grants g ON g.recording_id = r.id
    WHERE r.call_session_id = _call_session_id AND r.status = 'available' AND r.retention_until > NOW()
      AND g.grantee_user_id = auth.uid() AND g.revoked_at IS NULL AND g.expires_at > NOW()
  );
$nexus_fn$;
DROP POLICY IF EXISTS nexuspro_telephony_summaries_owner_scope ON public.nexuspro_telephony_call_summaries;
CREATE POLICY nexuspro_telephony_summaries_owner_scope
  ON public.nexuspro_telephony_call_summaries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role::text = 'admin'));
NOTIFY pgrst, 'reload schema';
