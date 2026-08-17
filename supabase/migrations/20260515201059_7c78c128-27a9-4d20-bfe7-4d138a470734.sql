-- Insert default system settings if they don't exist
INSERT INTO public.system_settings (key, value)
VALUES 
  ('google_feed_url', 'https://www.hfmultiferramentas.com.br/pasta_do_feed/google_shopping.xml'),
  ('content_ai_model', 'google/gemini-2.0-flash'),
  ('ai_model', 'google/gemini-2.0-flash')
ON CONFLICT (key) DO NOTHING;
