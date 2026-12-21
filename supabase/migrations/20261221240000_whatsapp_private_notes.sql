-- Notas privadas da conversa (só a equipe vê; nunca vão ao cliente): resumos automáticos e notas manuais.
CREATE TABLE IF NOT EXISTS public.whatsapp_conversation_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual','bridge_summary','handoff_summary','manual_summary')),
  content TEXT NOT NULL,
  source_conversation_id UUID REFERENCES public.whatsapp_conversations(id) ON DELETE SET NULL,
  author_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS whatsapp_conversation_notes_conv_idx ON public.whatsapp_conversation_notes(conversation_id, created_at DESC);
ALTER TABLE public.whatsapp_conversation_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_conversation_notes FROM anon;
-- Quem enxerga a conversa enxerga as notas (herda a política de whatsapp_conversations).
DROP POLICY IF EXISTS conversation_notes_read ON public.whatsapp_conversation_notes;
CREATE POLICY conversation_notes_read ON public.whatsapp_conversation_notes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.whatsapp_conversations c WHERE c.id = conversation_id));
DROP POLICY IF EXISTS conversation_notes_insert ON public.whatsapp_conversation_notes;
CREATE POLICY conversation_notes_insert ON public.whatsapp_conversation_notes FOR INSERT TO authenticated
  WITH CHECK (kind = 'manual' AND author_id = auth.uid() AND EXISTS (SELECT 1 FROM public.whatsapp_conversations c WHERE c.id = conversation_id));
NOTIFY pgrst, 'reload schema';
