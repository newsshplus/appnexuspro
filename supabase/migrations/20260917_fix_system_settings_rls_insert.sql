-- Assegura que RLS está habilitado na tabela
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- Remove políticas caso já existam (idempotência)
DROP POLICY IF EXISTS "Enable insert for authenticated users" ON public.system_settings;
DROP POLICY IF EXISTS "Enable update for authenticated users" ON public.system_settings;

-- Cria política permitindo INSERT para usuários autenticados
CREATE POLICY "Enable insert for authenticated users"
  ON public.system_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- Cria política permitindo UPDATE para usuários autenticados
CREATE POLICY "Enable update for authenticated users"
  ON public.system_settings
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);
