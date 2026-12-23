-- CONTAS A RECEBER: títulos de clientes, com vencimento, pagamento, promessa e histórico. Pode rodar mais de uma vez.
-- Administrador e financeiro veem e alteram tudo. Vendedor vê só os títulos passados a ele e só registra contato e promessa.
CREATE TABLE IF NOT EXISTS public.receivables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID DEFAULT auth.uid(),
  assigned_to UUID,
  customer_name TEXT NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 300),
  customer_doc TEXT NOT NULL DEFAULT '',
  customer_email TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  order_number TEXT NOT NULL DEFAULT '',
  doc_number TEXT NOT NULL DEFAULT '',
  parcel TEXT NOT NULL DEFAULT '',
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  due_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','pago','cancelado')),
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  paid_on DATE,
  promise_on DATE,
  contacted_on DATE,
  import_key TEXT,
  note TEXT,
  history JSONB NOT NULL DEFAULT '[]'::jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS receivables_import_key_idx ON public.receivables (import_key);
CREATE INDEX IF NOT EXISTS receivables_open_idx ON public.receivables (due_on) WHERE status = 'aberto';
CREATE INDEX IF NOT EXISTS receivables_assigned_idx ON public.receivables (assigned_to);

-- O banco escreve o histórico e impede o vendedor de mudar valor, vencimento ou pagamento.
CREATE OR REPLACE FUNCTION public.receivables_guard() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v JSONB := '{}'::jsonb; p DATE; c DATE; n TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.history := '[]'::jsonb; NEW.created_at := now(); NEW.created_by := COALESCE(auth.uid(), NEW.created_by); v := '{"new":true}'::jsonb;
  ELSE
    IF auth.uid() IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','financeiro')) THEN
      p := NEW.promise_on; c := NEW.contacted_on; n := NEW.note; NEW := OLD; NEW.promise_on := p; NEW.contacted_on := c; NEW.note := n;
    END IF;
    NEW.history := OLD.history; NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
    IF NEW.status IS DISTINCT FROM OLD.status THEN v := v || jsonb_build_object('status', NEW.status); END IF;
    IF NEW.paid_amount IS DISTINCT FROM OLD.paid_amount THEN v := v || jsonb_build_object('paid', NEW.paid_amount); END IF;
    IF NEW.amount IS DISTINCT FROM OLD.amount THEN v := v || jsonb_build_object('amount', NEW.amount); END IF;
    IF NEW.due_on IS DISTINCT FROM OLD.due_on THEN v := v || jsonb_build_object('due', NEW.due_on); END IF;
    IF NEW.promise_on IS DISTINCT FROM OLD.promise_on THEN v := v || jsonb_build_object('promise', NEW.promise_on); END IF;
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN v := v || jsonb_build_object('to', NEW.assigned_to); END IF;
  END IF;
  IF length(trim(COALESCE(NEW.note, ''))) > 0 THEN v := v || jsonb_build_object('note', left(trim(NEW.note), 1000)); END IF;
  NEW.note := NULL; NEW.updated_at := now();
  IF v <> '{}'::jsonb THEN NEW.history := NEW.history || jsonb_build_array(v || jsonb_build_object('at', now(), 'by', auth.uid())); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS receivables_guard ON public.receivables;
CREATE TRIGGER receivables_guard BEFORE INSERT OR UPDATE ON public.receivables FOR EACH ROW EXECUTE FUNCTION public.receivables_guard();

ALTER TABLE public.receivables ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.receivables FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.receivables TO authenticated;
GRANT ALL ON public.receivables TO service_role;
DROP POLICY IF EXISTS receivables_manage ON public.receivables;
CREATE POLICY receivables_manage ON public.receivables FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','financeiro')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text IN ('admin','superadmin','financeiro')));
DROP POLICY IF EXISTS receivables_seller_read ON public.receivables;
CREATE POLICY receivables_seller_read ON public.receivables FOR SELECT TO authenticated USING (assigned_to = auth.uid());
DROP POLICY IF EXISTS receivables_seller_note ON public.receivables;
CREATE POLICY receivables_seller_note ON public.receivables FOR UPDATE TO authenticated USING (assigned_to = auth.uid()) WITH CHECK (assigned_to = auth.uid());

NOTIFY pgrst, 'reload schema';
SELECT (SELECT count(*) FROM pg_policies WHERE tablename = 'receivables') AS regras,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.receivables'::regclass) AS protegida;
