
INSERT INTO storage.buckets (id, name, public) VALUES ('score-attachments', 'score-attachments', false);

CREATE POLICY "Users can upload score attachments" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'score-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users can view own score attachments" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'score-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users can delete own score attachments" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'score-attachments' AND (storage.foldername(name))[1] = auth.uid()::text);
