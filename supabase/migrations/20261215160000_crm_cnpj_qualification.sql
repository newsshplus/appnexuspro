-- CRM: dados da Receita Federal (CNPJ) e score de qualificação na ficha do cliente. Aditiva.
ALTER TABLE public.crm_contacts
  ADD COLUMN IF NOT EXISTS cnpj text,
  ADD COLUMN IF NOT EXISTS cnpj_razao_social text,
  ADD COLUMN IF NOT EXISTS cnpj_situacao text,
  ADD COLUMN IF NOT EXISTS cnpj_abertura date,
  ADD COLUMN IF NOT EXISTS cnpj_porte text,
  ADD COLUMN IF NOT EXISTS cnpj_capital numeric,
  ADD COLUMN IF NOT EXISTS cnpj_consultado_em timestamptz,
  ADD COLUMN IF NOT EXISTS qualification_score smallint;
CREATE INDEX IF NOT EXISTS crm_contacts_cnpj_idx ON public.crm_contacts (cnpj) WHERE cnpj IS NOT NULL;
