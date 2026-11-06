-- ============================================================================
-- TABELAS FISCAIS: NCM, TIPI, TEC, CEST, CEST×NCM e CFOP (carga manual ou automática mensal)
-- Cada carga grava com um "lote" e só depois remove o lote antigo (nunca deixa a tabela vazia se algo falhar).
-- Colunas extras (jsonb) guardam qualquer coluna do arquivo que o sistema ainda não conhece. Idempotente.
-- ============================================================================

-- Campos novos nas tabelas existentes
ALTER TABLE public.ncm_directory
  ADD COLUMN IF NOT EXISTS nivel TEXT, ADD COLUMN IF NOT EXISTS hierarquia TEXT,
  ADD COLUMN IF NOT EXISTS aliquota_ipi TEXT, ADD COLUMN IF NOT EXISTS aliquota_ii TEXT,
  ADD COLUMN IF NOT EXISTS extras JSONB, ADD COLUMN IF NOT EXISTS lote_sync UUID, ADD COLUMN IF NOT EXISTS atualizado_em TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.tipi_ncm
  ADD COLUMN IF NOT EXISTS extras JSONB, ADD COLUMN IF NOT EXISTS lote_sync UUID, ADD COLUMN IF NOT EXISTS atualizado_em TIMESTAMPTZ DEFAULT now();

CREATE TABLE IF NOT EXISTS public.tec_ii (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ncm TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '',
  ii_percent TEXT, tec_percent TEXT, marcador TEXT, excecao TEXT,
  extras JSONB, lote_sync UUID, atualizado_em TIMESTAMPTZ DEFAULT now(), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.cest (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cest TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '', segmento TEXT,
  extras JSONB, lote_sync UUID, atualizado_em TIMESTAMPTZ DEFAULT now(), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.cest_ncm (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cest TEXT NOT NULL, ncm TEXT NOT NULL, descricao TEXT,
  extras JSONB, lote_sync UUID, atualizado_em TIMESTAMPTZ DEFAULT now(), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.cfop (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '', ambito TEXT,
  extras JSONB, lote_sync UUID, atualizado_em TIMESTAMPTZ DEFAULT now(), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tec_ii_ncm ON public.tec_ii (ncm);
CREATE INDEX IF NOT EXISTS idx_cest_cest ON public.cest (cest);
CREATE INDEX IF NOT EXISTS idx_cest_ncm_ncm ON public.cest_ncm (ncm);
CREATE INDEX IF NOT EXISTS idx_cest_ncm_cest ON public.cest_ncm (cest);
CREATE INDEX IF NOT EXISTS idx_cfop_codigo ON public.cfop (codigo);
CREATE INDEX IF NOT EXISTS idx_ncm_directory_codigo ON public.ncm_directory (codigo);
CREATE INDEX IF NOT EXISTS idx_ncm_directory_lote ON public.ncm_directory (lote_sync);
CREATE INDEX IF NOT EXISTS idx_tipi_ncm_lote ON public.tipi_ncm (lote_sync);

-- Histórico das cargas (manual e automática)
CREATE TABLE IF NOT EXISTS public.fiscal_sync_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tabela TEXT NOT NULL, origem TEXT NOT NULL DEFAULT 'manual', status TEXT NOT NULL DEFAULT 'rodando',
  registros INTEGER, anterior INTEGER, fonte TEXT, erro TEXT,
  iniciado_em TIMESTAMPTZ NOT NULL DEFAULT now(), concluido_em TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_fiscal_sync_log_tab ON public.fiscal_sync_log (tabela, iniciado_em DESC);

-- Acesso: todos os usuários logados leem; só o servidor (service role) grava
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['tec_ii', 'cest', 'cest_ncm', 'cfop', 'fiscal_sync_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'fiscal_read_' || t, t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', 'fiscal_read_' || t, t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
