
CREATE TABLE public.tipi_change_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ncm TEXT NOT NULL,
  ex TEXT,
  descricao TEXT,
  old_aliquota TEXT,
  new_aliquota TEXT NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tipi_change_log_detected_at ON public.tipi_change_log(detected_at DESC);
CREATE INDEX idx_tipi_change_log_ncm ON public.tipi_change_log(ncm);

GRANT SELECT ON public.tipi_change_log TO authenticated;
GRANT ALL ON public.tipi_change_log TO service_role;

ALTER TABLE public.tipi_change_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view TIPI change log"
  ON public.tipi_change_log FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.alert_rules (tipo, nome, descricao, ativo)
VALUES (
  'ncm_aliquota_alterada',
  'Alteração de Alíquota TIPI',
  'Dispara quando a verificação semanal detecta divergência de alíquota entre a TIPI oficial da Receita Federal e o valor salvo no sistema para NCMs cadastrados.',
  false
)
ON CONFLICT DO NOTHING;
