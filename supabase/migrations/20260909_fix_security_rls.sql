-- ==========================================
-- CORREÇÃO DE SEGURANÇA: ATIVAÇÃO DE RLS E POLÍTICAS RESTRITIVAS
-- Data: 2026-09-09
-- ==========================================

-- 1. Habilitar RLS em todas as tabelas críticas
ALTER TABLE IF EXISTS whatsapp_inboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS whatsapp_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS whatsapp_inbox_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS system_settings ENABLE ROW LEVEL SECURITY;

-- 2. Limpar políticas antigas/inseguras (evita duplicidade)
DO $$
BEGIN
    -- Inboxes
    DROP POLICY IF EXISTS "Allow all for whatsapp_inboxes" ON whatsapp_inboxes;
    DROP POLICY IF EXISTS "inbox_select_own" ON whatsapp_inboxes;
    DROP POLICY IF EXISTS "inbox_insert_admin" ON whatsapp_inboxes;
    DROP POLICY IF EXISTS "inbox_update_admin" ON whatsapp_inboxes;
    DROP POLICY IF EXISTS "inbox_delete_admin" ON whatsapp_inboxes;

    -- Conversations
    DROP POLICY IF EXISTS "Allow all for whatsapp_conversations" ON whatsapp_conversations;
    DROP POLICY IF EXISTS "conv_select_own" ON whatsapp_conversations;
    DROP POLICY IF EXISTS "conv_insert_own" ON whatsapp_conversations;
    DROP POLICY IF EXISTS "conv_update_own" ON whatsapp_conversations;
    DROP POLICY IF EXISTS "conv_manage_own" ON whatsapp_conversations;

    -- Messages
    DROP POLICY IF EXISTS "Allow all for whatsapp_messages" ON whatsapp_messages;
    DROP POLICY IF EXISTS "msg_select_own" ON whatsapp_messages;
    DROP POLICY IF EXISTS "msg_insert_own" ON whatsapp_messages;
    DROP POLICY IF EXISTS "msg_update_own" ON whatsapp_messages;
    DROP POLICY IF EXISTS "msg_manage_own" ON whatsapp_messages;

    -- Permissions
    DROP POLICY IF EXISTS "Allow all for whatsapp_inbox_permissions" ON whatsapp_inbox_permissions;
    DROP POLICY IF EXISTS "perm_select_own" ON whatsapp_inbox_permissions;
    DROP POLICY IF EXISTS "perm_manage_admin" ON whatsapp_inbox_permissions;

    -- Settings
    DROP POLICY IF EXISTS "Allow public read on system_settings" ON system_settings;
    DROP POLICY IF EXISTS "Allow authenticated all on system_settings" ON system_settings;
    DROP POLICY IF EXISTS "Admins can manage settings" ON system_settings;
    DROP POLICY IF EXISTS "Admins manage system settings" ON system_settings;
    DROP POLICY IF EXISTS "Authenticated can read system settings" ON system_settings;
    DROP POLICY IF EXISTS "settings_read_auth" ON system_settings;
END $$;

-- ==========================================
-- DEFINIÇÃO DE POLÍTICAS SEGURAS
-- ==========================================

-- WHATSAPP_INBOXES
CREATE POLICY "inbox_select_own" ON whatsapp_inboxes FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM whatsapp_inbox_permissions p
    WHERE p.inbox_id = whatsapp_inboxes.id AND p.user_id = auth.uid()
  )
);

CREATE POLICY "inbox_insert_admin" ON whatsapp_inboxes FOR INSERT WITH CHECK (
  (auth.jwt() ->> 'role') = 'service_role'
);

CREATE POLICY "inbox_update_admin" ON whatsapp_inboxes FOR UPDATE USING (
  (auth.jwt() ->> 'role') = 'service_role'
);

CREATE POLICY "inbox_delete_admin" ON whatsapp_inboxes FOR DELETE USING (
  (auth.jwt() ->> 'role') = 'service_role'
);

-- WHATSAPP_CONVERSATIONS
CREATE POLICY "conv_select_own" ON whatsapp_conversations FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM whatsapp_inbox_permissions p
    WHERE p.inbox_id = whatsapp_conversations.inbox_id AND p.user_id = auth.uid()
  )
);

CREATE POLICY "conv_insert_own" ON whatsapp_conversations FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM whatsapp_inbox_permissions p
    WHERE p.inbox_id = whatsapp_conversations.inbox_id AND p.user_id = auth.uid()
  )
);

CREATE POLICY "conv_update_own" ON whatsapp_conversations FOR UPDATE USING (
  EXISTS (
    SELECT 1 FROM whatsapp_inbox_permissions p
    WHERE p.inbox_id = whatsapp_conversations.inbox_id AND p.user_id = auth.uid()
  )
);

-- WHATSAPP_MESSAGES
CREATE POLICY "msg_select_own" ON whatsapp_messages FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM whatsapp_inbox_permissions p
    WHERE p.inbox_id = whatsapp_messages.inbox_id AND p.user_id = auth.uid()
  )
);

CREATE POLICY "msg_insert_own" ON whatsapp_messages FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM whatsapp_conversations c
    JOIN whatsapp_inbox_permissions p ON p.inbox_id = c.inbox_id
    WHERE c.id = whatsapp_messages.conversation_id
    AND p.user_id = auth.uid()
  )
);

CREATE POLICY "msg_update_own" ON whatsapp_messages FOR UPDATE USING (
  EXISTS (
    SELECT 1 FROM whatsapp_conversations c
    JOIN whatsapp_inbox_permissions p ON p.inbox_id = c.inbox_id
    WHERE c.id = whatsapp_messages.conversation_id AND p.user_id = auth.uid()
  )
);

-- SYSTEM_SETTINGS
CREATE POLICY "settings_read_auth" ON system_settings FOR SELECT USING (auth.role() = 'authenticated');

-- WHATSAPP_INBOX_PERMISSIONS
CREATE POLICY "perms_select_own" ON whatsapp_inbox_permissions FOR SELECT USING (user_id = auth.uid());