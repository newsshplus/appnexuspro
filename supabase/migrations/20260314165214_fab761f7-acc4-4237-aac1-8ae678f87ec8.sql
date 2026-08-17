
-- Add canal column to seller_goals
ALTER TABLE public.seller_goals ADD COLUMN IF NOT EXISTS canal text NOT NULL DEFAULT '';

-- Drop old unique constraint (vendedor, mes, ano) and create new one including canal
ALTER TABLE public.seller_goals DROP CONSTRAINT IF EXISTS seller_goals_vendedor_mes_ano_key;
ALTER TABLE public.seller_goals ADD CONSTRAINT seller_goals_vendedor_mes_ano_canal_key UNIQUE (vendedor, mes, ano, canal);
