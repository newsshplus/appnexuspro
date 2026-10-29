-- Inventário do banco REAL (somente leitura). Rode no SQL Editor do Supabase e salve o resultado (1 linha, JSON)
-- em supabase/snapshots/AAAAMMDD_inventario.json. Serve para comparar com as migrations do repositório.
SELECT jsonb_pretty(jsonb_build_object(
  'gerado_em', now(),
  'versao', version(),
  'tabelas', (SELECT jsonb_agg(jsonb_build_object('tabela', c.relname, 'rls', c.relrowsecurity,
        'colunas', (SELECT jsonb_agg(jsonb_build_object('nome', a.attname, 'tipo', format_type(a.atttypid, a.atttypmod), 'nulo', NOT a.attnotnull,
                    'padrao', pg_get_expr(d.adbin, d.adrelid), 'gerada', a.attgenerated <> '') ORDER BY a.attnum)
                    FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                    WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped)) ORDER BY c.relname)
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p')),
  'views', (SELECT jsonb_agg(jsonb_build_object('nome', c.relname, 'tipo', c.relkind, 'def', pg_get_viewdef(c.oid)) ORDER BY c.relname)
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('v','m')),
  'funcoes', (SELECT jsonb_agg(jsonb_build_object('assinatura', p.oid::regprocedure::text, 'security_definer', p.prosecdef,
        'def', pg_get_functiondef(p.oid)) ORDER BY p.oid::regprocedure::text)
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prokind = 'f'),
  'politicas', (SELECT jsonb_agg(jsonb_build_object('tabela', tablename, 'nome', policyname, 'cmd', cmd, 'roles', roles, 'using', qual, 'check', with_check) ORDER BY tablename, policyname)
        FROM pg_policies WHERE schemaname = 'public'),
  'indices', (SELECT jsonb_agg(indexdef ORDER BY indexname) FROM pg_indexes WHERE schemaname = 'public'),
  'gatilhos', (SELECT jsonb_agg(pg_get_triggerdef(t.oid) ORDER BY t.tgname) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal),
  'cron', (SELECT COALESCE(jsonb_agg(jsonb_build_object('nome', jobname, 'agenda', schedule, 'comando', command) ORDER BY jobname), '[]'::jsonb) FROM cron.job),
  'migrations_aplicadas', (SELECT COALESCE(jsonb_agg(version ORDER BY version), '[]'::jsonb) FROM supabase_migrations.schema_migrations)
)) AS inventario;
