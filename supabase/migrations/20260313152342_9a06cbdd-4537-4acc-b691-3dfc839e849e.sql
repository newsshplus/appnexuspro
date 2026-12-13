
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

-- Segurança e permissões:
-- Não alterar RLS nem criar policies nesta migration histórica.
-- Estas tabelas já são utilizadas pela aplicação e podem existir em produção
-- com políticas próprias. A migration 20261101c_security_c_rls.sql aplica
-- a matriz de permissões consolidada depois de verificar a existência das tabelas.
-- CREATE TABLE IF NOT EXISTS acima apenas cria uma tabela ausente; nunca
-- substitui, renomeia, limpa ou modifica a estrutura de uma tabela existente.
