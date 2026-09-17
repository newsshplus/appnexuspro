DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT c.table_name, c.column_name, c.data_type
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public'
      AND c.column_default IS NULL
      AND (
        (c.column_name = 'id' AND c.data_type = 'uuid')
        OR (c.column_name IN ('created_at','updated_at') AND c.data_type LIKE 'timestamp%')
      )
  LOOP
    IF r.column_name = 'id' THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id SET DEFAULT gen_random_uuid()', r.table_name);
    ELSE
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT now()', r.table_name, r.column_name);
    END IF;
  END LOOP;
END $$;