-- Add INSERT policy for ecommerce_sync_logs
CREATE POLICY "Users can insert sync logs for their integrations"
ON public.ecommerce_sync_logs
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.ecommerce_integrations
    WHERE public.ecommerce_integrations.id = integration_id
    AND public.ecommerce_integrations.user_id = auth.uid()
  )
);

-- Add UPDATE policy for ecommerce_sync_logs
CREATE POLICY "Users can update sync logs for their integrations"
ON public.ecommerce_sync_logs
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.ecommerce_integrations
    WHERE public.ecommerce_integrations.id = integration_id
    AND public.ecommerce_integrations.user_id = auth.uid()
  )
);

-- Add DELETE policy for ecommerce_sync_logs
CREATE POLICY "Users can delete sync logs for their integrations"
ON public.ecommerce_sync_logs
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.ecommerce_integrations
    WHERE public.ecommerce_integrations.id = integration_id
    AND public.ecommerce_integrations.user_id = auth.uid()
  )
);

-- Also ensure GRANTs are correct
GRANT INSERT, UPDATE, DELETE ON public.ecommerce_sync_logs TO authenticated;
