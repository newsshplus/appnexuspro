-- Migration para garantir que a tabela system_settings tenha uma restrição UNIQUE na coluna key.
-- Resolve erro no ON CONFLICT ao salvar configurações no AdminPage.

-- 1. Remove duplicatas exatas para a mesma key mantendo o registro mais recente
DELETE FROM public.system_settings
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY key ORDER BY updated_at DESC, created_at DESC) as row_num
    FROM public.system_settings
    WHERE key IS NOT NULL
  ) t WHERE t.row_num > 1
);

-- 2. Cria a constraint
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'system_settings_key_key'
    ) THEN
        ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_key_key UNIQUE (key);
    END IF;
END
$$;
