-- Central de alertas: cadastro de regras
CREATE TABLE public.alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL UNIQUE,
  nome text NOT NULL,
  descricao text,
  ativo boolean NOT NULL DEFAULT false,
  destinatario text,
  configurado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_run_at timestamptz,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.alert_rules TO authenticated;
GRANT ALL ON public.alert_rules TO service_role;

ALTER TABLE public.alert_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read alert rules"
  ON public.alert_rules FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins insert alert rules"
  ON public.alert_rules FOR INSERT
  TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins update alert rules"
  ON public.alert_rules FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins delete alert rules"
  ON public.alert_rules FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER update_alert_rules_updated_at
  BEFORE UPDATE ON public.alert_rules
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Popula com o alerta de câmbio já ativo (reflete monitor-cambio existente)
INSERT INTO public.alert_rules (tipo, nome, descricao, ativo, destinatario)
VALUES
  ('cambio', 'Variação de Câmbio EUR/BRL',
   'Dispara quando a variação da cotação ultrapassa o limite configurado. Gerenciado por monitor-cambio.',
   true, NULL),
  ('estoque_critico', 'Estoque Crítico (&lt;7 dias)',
   'Alerta quando algum produto tem menos de 7 dias de cobertura com base no giro dos últimos 60 dias.',
   false, NULL),
  ('rfm_em_risco', 'Clientes em Risco (RFM)',
   'Alerta quando novos clientes entram nos segmentos "Em Risco" ou "Não Posso Perdê-los" nas últimas 24h.',
   false, NULL),
  ('reclamacao_nova', 'Nova Reclamação Recebida',
   'Alerta quando surge uma nova reclamação no Reclame Aqui desde a última verificação.',
   false, NULL);