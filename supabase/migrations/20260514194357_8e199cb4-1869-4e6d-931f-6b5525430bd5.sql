-- Create ecommerce_integrations table
CREATE TABLE public.ecommerce_integrations (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('woocommerce', 'magento')),
  store_url TEXT NOT NULL,
  consumer_key TEXT,
  consumer_secret TEXT,
  access_token TEXT, -- For Magento or future use
  lovable_store_id UUID, -- Reference to a store in Lovable (e.g., from profiles or another table)
  is_active BOOLEAN DEFAULT true,
  last_sync_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS for ecommerce_integrations
ALTER TABLE public.ecommerce_integrations ENABLE ROW LEVEL SECURITY;

-- Create policies for ecommerce_integrations
CREATE POLICY "Users can view their own ecommerce integrations" 
ON public.ecommerce_integrations FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own ecommerce integrations" 
ON public.ecommerce_integrations FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own ecommerce integrations" 
ON public.ecommerce_integrations FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own ecommerce integrations" 
ON public.ecommerce_integrations FOR DELETE USING (auth.uid() = user_id);

-- Create ecommerce_sync_logs table
CREATE TABLE public.ecommerce_sync_logs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  integration_id UUID NOT NULL REFERENCES public.ecommerce_integrations(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('success', 'error', 'in_progress')),
  message TEXT,
  products_synced INTEGER DEFAULT 0,
  products_updated INTEGER DEFAULT 0,
  details JSONB,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS for ecommerce_sync_logs
ALTER TABLE public.ecommerce_sync_logs ENABLE ROW LEVEL SECURITY;

-- Create policies for ecommerce_sync_logs
CREATE POLICY "Users can view sync logs for their integrations" 
ON public.ecommerce_sync_logs FOR SELECT 
USING (EXISTS (
  SELECT 1 FROM public.ecommerce_integrations 
  WHERE public.ecommerce_integrations.id = public.ecommerce_sync_logs.integration_id 
  AND public.ecommerce_integrations.user_id = auth.uid()
));

-- Function to update updated_at timestamp
CREATE TRIGGER update_ecommerce_integrations_updated_at
BEFORE UPDATE ON public.ecommerce_integrations
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();