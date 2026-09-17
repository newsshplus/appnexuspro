-- Add magento_username and magento_password columns to ecommerce_integrations
ALTER TABLE public.ecommerce_integrations
  ADD COLUMN IF NOT EXISTS magento_username text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS magento_password text DEFAULT NULL;
