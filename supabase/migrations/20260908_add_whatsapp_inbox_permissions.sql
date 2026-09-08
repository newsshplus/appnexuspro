-- ============================================================
-- MIGRATION: whatsapp_inbox_permissions
-- Data: 2026-09-08
-- Permissões de usuários por Caixa de Entrada (Multi-tenant / Multi-inbox)
-- ============================================================

CREATE TABLE IF NOT EXISTS whatsapp_inbox_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  inbox_id UUID NOT NULL REFERENCES whatsapp_inboxes(id) ON DELETE CASCADE,
  can_send BOOLEAN DEFAULT true,
  can_read BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, inbox_id)
);

ALTER TABLE whatsapp_inbox_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all for whatsapp_inbox_permissions" ON whatsapp_inbox_permissions;
CREATE POLICY "Allow all for whatsapp_inbox_permissions" ON whatsapp_inbox_permissions FOR ALL USING (true) WITH CHECK (true);
