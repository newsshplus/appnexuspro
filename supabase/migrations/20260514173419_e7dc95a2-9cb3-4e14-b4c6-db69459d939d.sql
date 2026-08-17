-- Tabela de configurações específicas do e-commerce
CREATE TABLE IF NOT EXISTS public.ecommerce_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    stock_critical_threshold INTEGER DEFAULT 10,
    forecast_days INTEGER DEFAULT 30,
    update_interval_minutes INTEGER DEFAULT 15,
    magento_store_view_id INTEGER DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    UNIQUE(user_id)
);

-- Tabela para pedidos do Magento
CREATE TABLE IF NOT EXISTS public.magento_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    magento_order_id TEXT UNIQUE NOT NULL,
    increment_id TEXT NOT NULL,
    customer_id TEXT,
    customer_name TEXT,
    customer_email TEXT,
    total_amount DECIMAL(12,2) NOT NULL,
    subtotal DECIMAL(12,2),
    tax_amount DECIMAL(12,2),
    shipping_amount DECIMAL(12,2),
    status TEXT NOT NULL,
    order_date TIMESTAMP WITH TIME ZONE NOT NULL,
    canal TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Tabela para itens dos pedidos
CREATE TABLE IF NOT EXISTS public.magento_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID REFERENCES public.magento_orders(id) ON DELETE CASCADE,
    magento_item_id TEXT NOT NULL,
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    qty_ordered DECIMAL(10,2) NOT NULL,
    price DECIMAL(12,2) NOT NULL,
    row_total DECIMAL(12,2) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Tabela de histórico de estoque (para previsões)
CREATE TABLE IF NOT EXISTS public.magento_inventory_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku TEXT NOT NULL,
    stock_qty DECIMAL(10,2) NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Tabela para previsões de IA e sugestões
CREATE TABLE IF NOT EXISTS public.ecommerce_ai_forecasts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku TEXT UNIQUE NOT NULL,
    predicted_demand_next_30d DECIMAL(10,2),
    estimated_out_of_stock_date DATE,
    replenishment_suggestion DECIMAL(10,2),
    lead_time_days INTEGER,
    accuracy_metric DECIMAL(5,2),
    last_analysis_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Habilitar RLS
ALTER TABLE public.ecommerce_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magento_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magento_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magento_inventory_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ecommerce_ai_forecasts ENABLE ROW LEVEL SECURITY;

-- Políticas
CREATE POLICY "Users can manage their own ecommerce settings" ON public.ecommerce_settings
    FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Authenticated users can view orders" ON public.magento_orders
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can view order items" ON public.magento_order_items
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can view inventory logs" ON public.magento_inventory_logs
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can view AI forecasts" ON public.ecommerce_ai_forecasts
    FOR SELECT USING (auth.role() = 'authenticated');

-- Triggers para updated_at
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_ecommerce_settings_updated_at
    BEFORE UPDATE ON public.ecommerce_settings
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER update_magento_orders_updated_at
    BEFORE UPDATE ON public.magento_orders
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
