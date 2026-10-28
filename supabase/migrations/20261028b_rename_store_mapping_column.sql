-- Renomeia a coluna de mapeamento de loja (remove o nome do antigo provedor).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE column_name = 'lovable_store_id' AND table_schema = 'public') THEN
    EXECUTE (
      SELECT format('ALTER TABLE public.%I RENAME COLUMN lovable_store_id TO next_store_id', table_name)
      FROM information_schema.columns WHERE column_name = 'lovable_store_id' AND table_schema = 'public' LIMIT 1
    );
  END IF;
END $$;
