-- ============================================================
-- MIGRATION: Sistema de Mensagens WhatsApp (WhastApp Inbox)
-- Data: 2026-09-08
-- Descrição: Cria tabelas para caixa de entrada de WhatsApp
-- ============================================================

-- Tabela: Instâncias/conexões WhatsApp
CREATE TABLE IF NOT EXISTS whatsapp_inboxes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  name TEXT NOT NULL,
  evolution_api_url TEXT NOT NULL,
  evolution_api_key TEXT NOT NULL,
  instance_name TEXT NOT NULL,
  webhook_secret TEXT,
  status TEXT DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'connecting')),
  qr_code TEXT,
  phone_number TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Tabela: Conversas
CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  inbox_id UUID NOT NULL REFERENCES whatsapp_inboxes(id) ON DELETE CASCADE,
  contact_phone TEXT NOT NULL,
  contact_name TEXT,
  contact_avatar TEXT,
  last_message_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  last_message_preview TEXT,
  unread_count INTEGER DEFAULT 0,
  status TEXT DEFAULT 'open' CHECK (status IN ('open', 'closed', 'archived')),
  assigned_to UUID,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(inbox_id, contact_phone)
);

-- Tabela: Mensagens
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  inbox_id UUID NOT NULL REFERENCES whatsapp_inboxes(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  content TEXT,
  media_url TEXT,
  media_type TEXT CHECK (media_type IN ('image', 'video', 'audio', 'document', 'text')),
  media_mime TEXT,
  media_name TEXT,
  external_message_id TEXT UNIQUE,
  status TEXT DEFAULT 'received' CHECK (status IN ('received', 'sent', 'delivered', 'read', 'failed')),
  sent_by UUID,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_inbox ON whatsapp_conversations(inbox_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_last_message ON whatsapp_conversations(last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_conversation ON whatsapp_messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_created ON whatsapp_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_inboxes_org ON whatsapp_inboxes(organization_id);

-- RLS (Row Level Security)
ALTER TABLE whatsapp_inboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;

-- Policies permissivas (ajustar conforme necessidade de multi-tenancy)
DROP POLICY IF EXISTS "Allow all for whatsapp_inboxes" ON whatsapp_inboxes;
CREATE POLICY "Allow all for whatsapp_inboxes" ON whatsapp_inboxes FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for whatsapp_conversations" ON whatsapp_conversations;
CREATE POLICY "Allow all for whatsapp_conversations" ON whatsapp_conversations FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for whatsapp_messages" ON whatsapp_messages;
CREATE POLICY "Allow all for whatsapp_messages" ON whatsapp_messages FOR ALL USING (true) WITH CHECK (true);

-- Triggers para atualizar last_message_at
CREATE OR REPLACE FUNCTION update_conversation_last_message()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE whatsapp_conversations
  SET
    last_message_at = NEW.created_at,
    last_message_preview = COALESCE(NEW.content, '[mídia]'),
    unread_count = CASE WHEN NEW.direction = 'in' THEN unread_count + 1 ELSE unread_count END,
    updated_at = NOW()
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_conversation_last_message ON whatsapp_messages;
CREATE TRIGGER trigger_update_conversation_last_message
AFTER INSERT ON whatsapp_messages
FOR EACH ROW
EXECUTE FUNCTION update_conversation_last_message();
