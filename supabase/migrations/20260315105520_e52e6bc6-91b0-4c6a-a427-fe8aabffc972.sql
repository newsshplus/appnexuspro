
CREATE TABLE public.freight_edit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  freight_record_id uuid REFERENCES public.freight_records(id) ON DELETE CASCADE NOT NULL,
  user_id uuid NOT NULL,
  user_email text NOT NULL DEFAULT '',
  field_name text NOT NULL,
  old_value text,
  new_value text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.freight_edit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read freight_edit_logs"
  ON public.freight_edit_logs FOR SELECT TO authenticated USING (true);

CREATE POLICY "Authenticated users can insert freight_edit_logs"
  ON public.freight_edit_logs FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins can delete freight_edit_logs"
  ON public.freight_edit_logs FOR DELETE TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
