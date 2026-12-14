-- Compatibilidade do schema WhatsApp já existente no ambiente NexusPro.
-- A tabela foi criada antes da versão base do repositório e não contém
-- metadados de mídia nem o autor das mensagens de saída esperados pelo runtime.
ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS media_mime TEXT,
  ADD COLUMN IF NOT EXISTS media_name TEXT,
  ADD COLUMN IF NOT EXISTS sent_by UUID;
