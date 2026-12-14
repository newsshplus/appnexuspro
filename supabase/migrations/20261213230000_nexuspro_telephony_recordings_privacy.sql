-- NexusPro 2027 · Etapa 6/8 · Gravações e resumos privados
-- Preparação segura e independente de fornecedor.
-- Nenhuma chamada é gravada automaticamente. A gravação exige consentimento
-- explícito do participante interno e externo antes do início.
-- O browser nunca recebe acesso directo ao bucket de áudio.

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_recording_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_session_id UUID NOT NULL UNIQUE
    REFERENCES public.nexuspro_telephony_call_sessions(id) ON DELETE RESTRICT,
  assigned_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  caller_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (caller_status IN ('pending', 'granted', 'refused', 'withdrawn')),
  callee_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (callee_status IN ('pending', 'granted', 'refused', 'withdrawn')),
  notice_version TEXT NOT NULL,
  notice_presented_at TIMESTAMPTZ,
  caller_confirmed_at TIMESTAMPTZ,
  callee_confirmed_at TIMESTAMPTZ,
  withdrawn_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (caller_status <> 'granted' OR caller_confirmed_at IS NOT NULL)
    AND (callee_status <> 'granted' OR callee_confirmed_at IS NOT NULL)
  ),
  CHECK (
    (caller_status <> 'withdrawn' AND callee_status <> 'withdrawn')
    OR withdrawn_at IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS nexuspro_telephony_recording_consents_owner_idx
  ON public.nexuspro_telephony_recording_consents(assigned_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_recordings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_session_id UUID NOT NULL UNIQUE
    REFERENCES public.nexuspro_telephony_call_sessions(id) ON DELETE RESTRICT,
  assigned_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  bucket_id TEXT NOT NULL DEFAULT 'nexuspro-private-call-recordings',
  object_path TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL
    CHECK (content_type IN ('audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/mp4')),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  status TEXT NOT NULL DEFAULT 'quarantined'
    CHECK (status IN ('quarantined', 'available', 'deletion_pending', 'deleted', 'failed')),
  retention_until TIMESTAMPTZ,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'available' OR retention_until IS NOT NULL),
  CHECK (status <> 'deleted' OR deleted_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS nexuspro_telephony_recordings_owner_idx
  ON public.nexuspro_telephony_recordings(assigned_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS nexuspro_telephony_recordings_retention_idx
  ON public.nexuspro_telephony_recordings(retention_until)
  WHERE status = 'available';

CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_call_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_session_id UUID NOT NULL UNIQUE
    REFERENCES public.nexuspro_telephony_call_sessions(id) ON DELETE RESTRICT,
  recording_id UUID REFERENCES public.nexuspro_telephony_recordings(id) ON DELETE SET NULL,
  assigned_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  summary_text TEXT NOT NULL,
  key_points JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(key_points) = 'array'),
  follow_up_items JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(follow_up_items) = 'array'),
  model_name TEXT,
  redacted BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'reviewed', 'published', 'withdrawn')),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS nexuspro_telephony_call_summaries_owner_idx
  ON public.nexuspro_telephony_call_summaries(assigned_user_id, generated_at DESC);

-- Política de retenção tem de ser definida conscientemente pelo administrador.
-- Sem configuração explícita, gravações permanecem indisponíveis para consulta.
CREATE TABLE IF NOT EXISTS public.nexuspro_telephony_recording_policy (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  retention_days INTEGER CHECK (retention_days IS NULL OR retention_days BETWEEN 1 AND 3650),
  notice_version TEXT,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT enabled OR (retention_days IS NOT NULL AND notice_version IS NOT NULL))
);

INSERT INTO public.nexuspro_telephony_recording_policy(id, enabled)
VALUES (TRUE, FALSE)
ON CONFLICT (id) DO NOTHING;

-- Bucket privado: upload, download e eliminação só por Edge Functions com service_role.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'nexuspro-private-call-recordings',
  'nexuspro-private-call-recordings',
  FALSE,
  104857600,
  ARRAY['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/mp4']
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

ALTER TABLE public.nexuspro_telephony_recording_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexuspro_telephony_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexuspro_telephony_call_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexuspro_telephony_recording_policy ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS nexuspro_telephony_recording_consents_read ON public.nexuspro_telephony_recording_consents;
CREATE POLICY nexuspro_telephony_recording_consents_read
  ON public.nexuspro_telephony_recording_consents
  FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid() OR public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS nexuspro_telephony_recordings_read ON public.nexuspro_telephony_recordings;
CREATE POLICY nexuspro_telephony_recordings_read
  ON public.nexuspro_telephony_recordings
  FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid() OR public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS nexuspro_telephony_summaries_read ON public.nexuspro_telephony_call_summaries;
CREATE POLICY nexuspro_telephony_summaries_read
  ON public.nexuspro_telephony_call_summaries
  FOR SELECT TO authenticated
  USING (assigned_user_id = auth.uid() OR public.app_is_admin(auth.uid()));

DROP POLICY IF EXISTS nexuspro_telephony_recording_policy_admin ON public.nexuspro_telephony_recording_policy;
CREATE POLICY nexuspro_telephony_recording_policy_admin
  ON public.nexuspro_telephony_recording_policy
  FOR ALL TO authenticated
  USING (public.app_is_admin(auth.uid()))
  WITH CHECK (public.app_is_admin(auth.uid()));

GRANT SELECT ON public.nexuspro_telephony_recording_consents,
  public.nexuspro_telephony_recordings,
  public.nexuspro_telephony_call_summaries TO authenticated;
GRANT SELECT ON public.nexuspro_telephony_recording_policy TO authenticated;
GRANT ALL ON public.nexuspro_telephony_recording_consents,
  public.nexuspro_telephony_recordings,
  public.nexuspro_telephony_call_summaries,
  public.nexuspro_telephony_recording_policy TO service_role;

REVOKE INSERT, UPDATE, DELETE ON public.nexuspro_telephony_recording_consents,
  public.nexuspro_telephony_recordings,
  public.nexuspro_telephony_call_summaries FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.nexuspro_telephony_recording_policy FROM PUBLIC, anon;
GRANT UPDATE ON public.nexuspro_telephony_recording_policy TO authenticated;

-- Defesa adicional: uma gravação só pode ficar disponível quando ambos os
-- participantes tiverem consentido e a política de gravação estiver activa.
CREATE OR REPLACE FUNCTION public.nexuspro_telephony_guard_recording_availability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $nexus_fn$
DECLARE
  v_consent public.nexuspro_telephony_recording_consents%ROWTYPE;
  v_policy public.nexuspro_telephony_recording_policy%ROWTYPE;
  v_call_owner UUID;
BEGIN
  SELECT assigned_user_id INTO v_call_owner
  FROM public.nexuspro_telephony_call_sessions
  WHERE id = NEW.call_session_id;

  IF v_call_owner IS NULL OR v_call_owner <> NEW.assigned_user_id THEN
    RAISE EXCEPTION 'A gravação não corresponde ao responsável pela chamada';
  END IF;

  IF NEW.status = 'available' THEN
    SELECT * INTO v_consent
    FROM public.nexuspro_telephony_recording_consents
    WHERE call_session_id = NEW.call_session_id;

    IF NOT FOUND
      OR v_consent.caller_status <> 'granted'
      OR v_consent.callee_status <> 'granted'
      OR v_consent.withdrawn_at IS NOT NULL
      OR v_consent.notice_presented_at IS NULL THEN
      RAISE EXCEPTION 'A gravação exige consentimento explícito dos dois participantes';
    END IF;

    SELECT * INTO v_policy
    FROM public.nexuspro_telephony_recording_policy
    WHERE id = TRUE;

    IF NOT FOUND OR NOT v_policy.enabled OR v_policy.retention_days IS NULL THEN
      RAISE EXCEPTION 'A política de gravação e retenção não está configurada';
    END IF;

    IF v_consent.notice_version <> v_policy.notice_version THEN
      RAISE EXCEPTION 'A versão do aviso apresentada não corresponde à política activa';
    END IF;

    IF NEW.retention_until IS NULL
      OR NEW.retention_until > NOW() + make_interval(days => v_policy.retention_days)
      OR NEW.retention_until <= NOW() THEN
      RAISE EXCEPTION 'Prazo de retenção inválido para a política configurada';
    END IF;
  END IF;

  RETURN NEW;
END;
$nexus_fn$;

REVOKE ALL ON FUNCTION public.nexuspro_telephony_guard_recording_availability() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS nexuspro_telephony_recording_availability_guard ON public.nexuspro_telephony_recordings;
CREATE TRIGGER nexuspro_telephony_recording_availability_guard
  BEFORE INSERT OR UPDATE OF status, retention_until, call_session_id, assigned_user_id
  ON public.nexuspro_telephony_recordings
  FOR EACH ROW
  EXECUTE FUNCTION public.nexuspro_telephony_guard_recording_availability();

COMMENT ON TABLE public.nexuspro_telephony_recording_consents IS
  'Consentimento separado por participante. A gravação exige confirmação explícita de ambos.';
COMMENT ON TABLE public.nexuspro_telephony_recordings IS
  'Metadados de áudio privado. Objectos do bucket só são acedidos por Edge Functions service_role.';
COMMENT ON TABLE public.nexuspro_telephony_call_summaries IS
  'Resumo e follow-ups da chamada, visíveis apenas ao responsável e administradores.';
COMMENT ON TABLE public.nexuspro_telephony_recording_policy IS
  'Gravação desligada por defeito. Retenção e versão do aviso exigem configuração explícita.';

-- A retirada de consentimento ou a alteração do estado para recusado/pendente
-- retira imediatamente a gravação da listagem disponível. A eliminação física
-- do objecto é executada posteriormente por uma Edge Function privilegiada.
CREATE OR REPLACE FUNCTION public.nexuspro_telephony_revoke_recording_access()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $nexus_fn$
BEGIN
  IF NEW.caller_status <> 'granted'
    OR NEW.callee_status <> 'granted'
    OR NEW.withdrawn_at IS NOT NULL THEN
    UPDATE public.nexuspro_telephony_recordings
    SET status = 'deletion_pending'
    WHERE call_session_id = NEW.call_session_id
      AND status = 'available';
  END IF;
  RETURN NEW;
END;
$nexus_fn$;

REVOKE ALL ON FUNCTION public.nexuspro_telephony_revoke_recording_access() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS nexuspro_telephony_revoke_recording_access ON public.nexuspro_telephony_recording_consents;
CREATE TRIGGER nexuspro_telephony_revoke_recording_access
  AFTER UPDATE OF caller_status, callee_status, withdrawn_at
  ON public.nexuspro_telephony_recording_consents
  FOR EACH ROW
  EXECUTE FUNCTION public.nexuspro_telephony_revoke_recording_access();

-- Desactivar la política ou mudar a versão do aviso invalida a disponibilidade
-- de gravações existentes até nova validação explícita.
CREATE OR REPLACE FUNCTION public.nexuspro_telephony_apply_recording_policy()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $nexus_fn$
BEGIN
  IF NOT NEW.enabled
    OR NEW.notice_version IS DISTINCT FROM OLD.notice_version
    OR NEW.retention_days IS DISTINCT FROM OLD.retention_days THEN
    UPDATE public.nexuspro_telephony_recordings
    SET status = 'deletion_pending'
    WHERE status = 'available';
  END IF;
  RETURN NEW;
END;
$nexus_fn$;

REVOKE ALL ON FUNCTION public.nexuspro_telephony_apply_recording_policy() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS nexuspro_telephony_apply_recording_policy ON public.nexuspro_telephony_recording_policy;
CREATE TRIGGER nexuspro_telephony_apply_recording_policy
  AFTER UPDATE OF enabled, notice_version, retention_days
  ON public.nexuspro_telephony_recording_policy
  FOR EACH ROW
  EXECUTE FUNCTION public.nexuspro_telephony_apply_recording_policy();
