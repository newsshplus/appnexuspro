-- Cria os 4 setores (valem para todas as caixas). Depois adicione os atendentes em WhatsApp > Equipas/Setores.
INSERT INTO public.whatsapp_teams (name, routing_keywords, sort_order, sla_minutes)
SELECT v.name, v.kw, v.ord, 10 FROM (VALUES
  ('Tele vendas', ARRAY['ligar','ligação','ligacao','telefone','consultor','orçamento','orcamento','cotação','cotacao','atacado','revenda'], 1),
  ('E-commerce',  ARRAY['site','loja online','carrinho','comprar','pedido online','link de pagamento','frete'], 2),
  ('SAC',         ARRAY['reclamação','reclamacao','troca','devolução','devolucao','atraso','defeito','garantia','rastreio','suporte'], 3),
  ('Financeiro',  ARRAY['boleto','pagamento','nota fiscal','nf','fatura','estorno','reembolso','cobrança','cobranca','pix'], 4)
) AS v(name, kw, ord)
WHERE NOT EXISTS (SELECT 1 FROM public.whatsapp_teams t WHERE t.inbox_id IS NULL AND lower(t.name) = lower(v.name));

-- E-commerce vira o setor padrão só se ainda não houver padrão.
UPDATE public.whatsapp_teams SET is_default = TRUE
 WHERE inbox_id IS NULL AND name = 'E-commerce'
   AND NOT EXISTS (SELECT 1 FROM public.whatsapp_teams WHERE inbox_id IS NULL AND is_default);
