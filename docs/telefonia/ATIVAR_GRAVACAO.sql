-- Ativa gravação + análise de chamadas SIP (executar no SQL Editor do Supabase)
ALTER TABLE public.nexuspro_telephony_recording_consents ADD COLUMN IF NOT EXISTS caller_method TEXT CHECK (caller_method IS NULL OR caller_method IN ('verbal', 'written'));
ALTER TABLE public.nexuspro_telephony_recording_consents ADD COLUMN IF NOT EXISTS callee_method TEXT CHECK (callee_method IS NULL OR callee_method IN ('verbal', 'written'));
ALTER TABLE public.nexuspro_telephony_call_summaries ADD COLUMN IF NOT EXISTS analysis jsonb;
ALTER TABLE public.nexuspro_telephony_call_summaries ADD COLUMN IF NOT EXISTS transcript_text text;
INSERT INTO public.nexuspro_telephony_recording_policy (id, enabled, retention_days, notice_version)
VALUES (TRUE, TRUE, 365, 'aviso-empresa-v1')
ON CONFLICT (id) DO UPDATE SET enabled = TRUE, retention_days = 365, notice_version = 'aviso-empresa-v1', updated_at = NOW();
NOTIFY pgrst, 'reload schema';

NOTIFY pgrst, 'reload schema';
