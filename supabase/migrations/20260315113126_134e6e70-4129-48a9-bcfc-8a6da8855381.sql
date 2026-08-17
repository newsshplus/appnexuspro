
-- Allow all authenticated users to update freight_records (sellers can fill missing data)
DROP POLICY IF EXISTS "Admins and financeiro can update freight_records" ON public.freight_records;

CREATE POLICY "Authenticated users can update freight_records" ON public.freight_records
  FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (true);
