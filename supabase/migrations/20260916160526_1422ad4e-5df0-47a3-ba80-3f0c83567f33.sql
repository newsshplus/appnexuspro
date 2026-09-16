ALTER TABLE public.ecommerce_integrations
  ADD COLUMN IF NOT EXISTS magento_username text,
  ADD COLUMN IF NOT EXISTS magento_password text;