
-- Table: fiscal_items (CDItem Industrial - from IPI_Itens.xlsx)
CREATE TABLE IF NOT EXISTS public.fiscal_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  valor_prazo numeric(12,2) DEFAULT 0,
  valor_vista numeric(12,2) DEFAULT 0,
  ipi_percent numeric(5,2) DEFAULT 0,
  valor_promo_prazo numeric(12,2),
  valor_promo_vista numeric(12,2),
  valor_lancar numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Table: google_feed_products (Google Shopping XML)
CREATE TABLE IF NOT EXISTS public.google_feed_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id text NOT NULL,
  title text NOT NULL DEFAULT '',
  link text,
  price numeric(12,2) DEFAULT 0,
  sale_price numeric(12,2),
  description text,
  product_type text,
  image_link text,
  brand text,
  gtin text,
  availability text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Table: tipi_ncm (TIPI Oficial)
CREATE TABLE IF NOT EXISTS public.tipi_ncm (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ncm text NOT NULL,
  ex text,
  descricao text NOT NULL DEFAULT '',
  aliquota text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Table: ncm_directory (Diretório NESH / NCM todos)
CREATE TABLE IF NOT EXISTS public.ncm_directory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  data_inicio text,
  data_fim text,
  tipo_ato text,
  numero_ato text,
  ano_ato text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- RLS: authenticated access only; later security migration applies role-specific policies.
ALTER TABLE public.fiscal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_feed_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tipi_ncm ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ncm_directory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read fiscal_items" ON public.fiscal_items;
CREATE POLICY "Allow public read fiscal_items" ON public.fiscal_items FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow public insert fiscal_items" ON public.fiscal_items;
CREATE POLICY "Allow public insert fiscal_items" ON public.fiscal_items FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Allow public delete fiscal_items" ON public.fiscal_items;
CREATE POLICY "Allow public delete fiscal_items" ON public.fiscal_items FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow public read google_feed" ON public.google_feed_products;
CREATE POLICY "Allow public read google_feed" ON public.google_feed_products FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow public insert google_feed" ON public.google_feed_products;
CREATE POLICY "Allow public insert google_feed" ON public.google_feed_products FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Allow public delete google_feed" ON public.google_feed_products;
CREATE POLICY "Allow public delete google_feed" ON public.google_feed_products FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow public read tipi_ncm" ON public.tipi_ncm;
CREATE POLICY "Allow public read tipi_ncm" ON public.tipi_ncm FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow public insert tipi_ncm" ON public.tipi_ncm;
CREATE POLICY "Allow public insert tipi_ncm" ON public.tipi_ncm FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Allow public delete tipi_ncm" ON public.tipi_ncm;
CREATE POLICY "Allow public delete tipi_ncm" ON public.tipi_ncm FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow public read ncm_directory" ON public.ncm_directory;
CREATE POLICY "Allow public read ncm_directory" ON public.ncm_directory FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow public insert ncm_directory" ON public.ncm_directory;
CREATE POLICY "Allow public insert ncm_directory" ON public.ncm_directory FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Allow public delete ncm_directory" ON public.ncm_directory;
CREATE POLICY "Allow public delete ncm_directory" ON public.ncm_directory FOR DELETE TO authenticated USING (true);
