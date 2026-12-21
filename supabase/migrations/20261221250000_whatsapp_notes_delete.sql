-- Autor pode apagar a própria nota manual.
DROP POLICY IF EXISTS conversation_notes_delete ON public.whatsapp_conversation_notes;
CREATE POLICY conversation_notes_delete ON public.whatsapp_conversation_notes FOR DELETE TO authenticated
  USING (kind = 'manual' AND author_id = auth.uid());
NOTIFY pgrst, 'reload schema';
