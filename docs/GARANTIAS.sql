-- GARANTIAS E DEFEITOS: casos de clientes, com fotos em pasta privada. Pode rodar mais de uma vez.
-- Vendedor vê e altera só os casos que abriu ou recebeu. Administrador vê todos.
CREATE TABLE IF NOT EXISTS public.warranty_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code BIGINT GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL DEFAULT auth.uid(),
  assigned_to UUID NOT NULL DEFAULT auth.uid(),
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','analise','cliente','envio','resolvido','recusado')),
  defect TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '' CHECK (length(detail) <= 4000),
  order_number TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL CHECK (length(product) BETWEEN 1 AND 500),
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_email TEXT NOT NULL DEFAULT '',
  bought_on DATE,
  received_on DATE,
  opened_on DATE NOT NULL DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date,
  due_on DATE NOT NULL,
  resolution TEXT NOT NULL DEFAULT '',
  closed_on DATE,
  cost NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  blame TEXT NOT NULL DEFAULT '' CHECK (blame IN ('','fabrica','transportadora','loja','cliente')),
  charge_to TEXT NOT NULL DEFAULT '',
  charge_status TEXT NOT NULL DEFAULT '' CHECK (charge_status IN ('','cobrado','aceito','negado')),
  recovered NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (recovered >= 0),
  photos TEXT[] NOT NULL DEFAULT '{}',
  note TEXT,
  history JSONB NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS warranty_cases_open_idx ON public.warranty_cases (due_on) WHERE status NOT IN ('resolvido','recusado');
CREATE INDEX IF NOT EXISTS warranty_cases_people_idx ON public.warranty_cases (assigned_to, created_by);

-- O histórico é escrito pelo banco: quem mudou, quando e o quê. A tela não consegue apagar.
CREATE OR REPLACE FUNCTION public.warranty_case_log() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v JSONB := '{}'::jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.history := '[]'::jsonb; NEW.created_at := now(); v := jsonb_build_object('status', NEW.status);
    IF auth.uid() IS NOT NULL THEN NEW.created_by := auth.uid(); END IF;
  ELSE
    NEW.history := OLD.history; NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
    IF NEW.status IS DISTINCT FROM OLD.status THEN v := v || jsonb_build_object('status', NEW.status); END IF;
    IF NEW.resolution IS DISTINCT FROM OLD.resolution THEN v := v || jsonb_build_object('resolution', NEW.resolution); END IF;
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN v := v || jsonb_build_object('to', NEW.assigned_to); END IF;
    IF NEW.charge_status IS DISTINCT FROM OLD.charge_status THEN v := v || jsonb_build_object('charge', NEW.charge_status); END IF;
    IF NEW.due_on IS DISTINCT FROM OLD.due_on THEN v := v || jsonb_build_object('due', NEW.due_on); END IF;
  END IF;
  IF length(trim(COALESCE(NEW.note, ''))) > 0 THEN v := v || jsonb_build_object('note', left(trim(NEW.note), 2000)); END IF;
  NEW.note := NULL; NEW.updated_at := now();
  IF v <> '{}'::jsonb THEN NEW.history := NEW.history || jsonb_build_array(v || jsonb_build_object('at', now(), 'by', auth.uid())); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS warranty_case_log ON public.warranty_cases;
CREATE TRIGGER warranty_case_log BEFORE INSERT OR UPDATE ON public.warranty_cases FOR EACH ROW EXECUTE FUNCTION public.warranty_case_log();

ALTER TABLE public.warranty_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.warranty_cases FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.warranty_cases TO authenticated;
GRANT ALL ON public.warranty_cases TO service_role;
DROP POLICY IF EXISTS warranty_read ON public.warranty_cases;
CREATE POLICY warranty_read ON public.warranty_cases FOR SELECT TO authenticated USING (created_by = auth.uid() OR assigned_to = auth.uid() OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin')));
DROP POLICY IF EXISTS warranty_new ON public.warranty_cases;
CREATE POLICY warranty_new ON public.warranty_cases FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid() AND (assigned_to = auth.uid() OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin'))));
DROP POLICY IF EXISTS warranty_change ON public.warranty_cases;
CREATE POLICY warranty_change ON public.warranty_cases FOR UPDATE TO authenticated USING (created_by = auth.uid() OR assigned_to = auth.uid() OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin'))) WITH CHECK (created_by = auth.uid() OR assigned_to = auth.uid() OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin')));
DROP POLICY IF EXISTS warranty_delete ON public.warranty_cases;
CREATE POLICY warranty_delete ON public.warranty_cases FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin')));

-- Fotos: pasta privada, só imagem, até 8 MB. Quem vê o caso vê as fotos dele.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
SELECT 'warranty-photos', 'warranty-photos', false, 8388608, ARRAY['image/jpeg','image/png','image/webp']
WHERE NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'warranty-photos');
DROP POLICY IF EXISTS warranty_photos_read ON storage.objects;
CREATE POLICY warranty_photos_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'warranty-photos' AND EXISTS (SELECT 1 FROM public.warranty_cases c WHERE c.id::text = (storage.foldername(name))[1]));
DROP POLICY IF EXISTS warranty_photos_new ON storage.objects;
CREATE POLICY warranty_photos_new ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'warranty-photos' AND EXISTS (SELECT 1 FROM public.warranty_cases c WHERE c.id::text = (storage.foldername(name))[1]));
DROP POLICY IF EXISTS warranty_photos_delete ON storage.objects;
CREATE POLICY warranty_photos_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'warranty-photos' AND EXISTS (SELECT 1 FROM public.warranty_cases c WHERE c.id::text = (storage.foldername(name))[1]));

NOTIFY pgrst, 'reload schema';
SELECT (SELECT count(*) FROM pg_policies WHERE tablename = 'warranty_cases') AS regras_dos_casos,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'warranty_photos%') AS regras_das_fotos,
       (SELECT NOT public FROM storage.buckets WHERE id = 'warranty-photos') AS pasta_privada;
