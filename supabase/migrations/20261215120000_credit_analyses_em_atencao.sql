-- Veredito "em_atencao" (faltam documentos/divergências) na carteira de risco.
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'public.credit_analyses'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%verdict%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE public.credit_analyses DROP CONSTRAINT %I', c); END IF;
  ALTER TABLE public.credit_analyses
    ADD CONSTRAINT credit_analyses_verdict_check
    CHECK (verdict IN ('aprovado','aprovado_com_ressalvas','em_atencao','reprovado'));
END $$;
