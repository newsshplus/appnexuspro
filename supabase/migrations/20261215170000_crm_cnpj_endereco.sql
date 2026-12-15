-- CRM: endereço, telefone e e-mail da Receita Federal para localizar a empresa no mapa. Aditiva.
ALTER TABLE public.crm_contacts
  ADD COLUMN IF NOT EXISTS cnpj_endereco text,
  ADD COLUMN IF NOT EXISTS cnpj_telefone text,
  ADD COLUMN IF NOT EXISTS cnpj_email text;
