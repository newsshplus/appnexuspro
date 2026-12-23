-- Carrinhos do Magento: para de trocar a data real pela hora da gravação e preenche o valor que faltava.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT g.tgname, c.relname
    FROM pg_trigger g
    JOIN pg_class c ON c.oid = g.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = g.tgfoid
    WHERE NOT g.tgisinternal AND n.nspname = 'public'
      AND c.relname IN ('abandoned_carts', 'magento_abandoned_carts')
      AND p.proname ILIKE '%updated_at%'
  LOOP
    EXECUTE format('DROP TRIGGER %I ON public.%I', t.tgname, t.relname);
  END LOOP;
END $$;

UPDATE public.abandoned_carts c
SET total_value = s.total
FROM (
  SELECT a.id, round(sum(coalesce((i->>'price')::numeric, 0) * coalesce((i->>'qty')::numeric, 0)), 2) AS total
  FROM public.abandoned_carts a
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a.items) = 'array' THEN a.items ELSE '[]'::jsonb END) i
  WHERE a.source_type = 'quote' AND coalesce(a.total_value, 0) = 0
  GROUP BY a.id
) s
WHERE c.id = s.id AND s.total > 0;

SELECT count(*) AS carrinhos,
       count(*) FILTER (WHERE coalesce(total_value, 0) = 0) AS sem_valor,
       (SELECT count(*) FROM pg_trigger g JOIN pg_proc p ON p.oid = g.tgfoid
        WHERE NOT g.tgisinternal AND g.tgrelid = 'public.abandoned_carts'::regclass
          AND p.proname ILIKE '%updated_at%') AS gatilhos_que_trocam_a_data
FROM public.abandoned_carts
WHERE source_type = 'quote';
