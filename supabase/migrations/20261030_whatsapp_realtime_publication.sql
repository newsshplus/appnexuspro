-- A caixa de entrada escuta whatsapp_messages em tempo real; sem a tabela na publicação
-- as mensagens novas só apareciam após recarregar a página.
DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.whatsapp_messages;
  EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.whatsapp_conversations;
  EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL; END;
END $$;
