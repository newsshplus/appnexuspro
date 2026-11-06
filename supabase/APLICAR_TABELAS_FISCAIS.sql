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

-- TIPI: a tabela já cadastrada é mais completa (capítulos, posições e EX) que o arquivo do site (só NCMs de 8 dígitos com IPI).
-- Em vez de substituir, MESCLA: atualiza a alíquota de quem já existe e inclui o que falta. Nada é apagado.
CREATE OR REPLACE FUNCTION public.fiscal_tipi_merge(p_rows JSONB, p_lote UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_upd INTEGER; v_ins INTEGER;
BEGIN
  WITH r AS (SELECT * FROM jsonb_to_recordset(p_rows) AS x(ncm TEXT, ex TEXT, descricao TEXT, aliquota TEXT, extras JSONB)),
  u AS (
    UPDATE public.tipi_ncm t
       SET aliquota = r.aliquota,
           descricao = CASE WHEN COALESCE(t.descricao, '') = '' THEN COALESCE(r.descricao, '') ELSE t.descricao END,
           extras = COALESCE(r.extras, t.extras), lote_sync = p_lote, atualizado_em = now()
      FROM r WHERE t.ncm = r.ncm AND t.ex IS NOT DISTINCT FROM r.ex
    RETURNING 1)
  SELECT count(*) INTO v_upd FROM u;

  WITH r AS (SELECT * FROM jsonb_to_recordset(p_rows) AS x(ncm TEXT, ex TEXT, descricao TEXT, aliquota TEXT, extras JSONB)),
  i AS (
    INSERT INTO public.tipi_ncm (ncm, ex, descricao, aliquota, extras, lote_sync)
    SELECT r.ncm, r.ex, COALESCE(r.descricao, ''), r.aliquota, r.extras, p_lote FROM r
     WHERE NOT EXISTS (SELECT 1 FROM public.tipi_ncm t WHERE t.ncm = r.ncm AND t.ex IS NOT DISTINCT FROM r.ex)
    RETURNING 1)
  SELECT count(*) INTO v_ins FROM i;
  RETURN jsonb_build_object('atualizados', v_upd, 'inseridos', v_ins);
END $$;
REVOKE ALL ON FUNCTION public.fiscal_tipi_merge(JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_tipi_merge(JSONB, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
