CREATE TABLE public.system_settings (
  key text PRIMARY KEY,
  value text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read settings" ON public.system_settings FOR SELECT TO public USING (true);
CREATE POLICY "Admins can manage settings" ON public.system_settings FOR ALL TO authenticated USING (has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

INSERT INTO public.system_settings (key, value) VALUES 
  ('sheets_url', 'https://docs.google.com/spreadsheets/d/1ujsUFHQ4MYS6yIcIDnxZu-jLEoqdL7zzkuIAm_XdeAI/edit?usp=sharing'),
  ('sheets_gid', '0');