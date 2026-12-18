-- SUPER ADMIN — rode no SQL Editor do Supabase (sbnexuspro). Troque SEU_EMAIL_AQUI pelo seu e-mail.
-- 1) Adicione o valor do enum e RODE ESTE BLOCO SOZINHO primeiro:
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'superadmin';

-- 2) Depois rode o restante (em outra execução):
INSERT INTO public.user_roles (user_id, role)
SELECT id, r::public.app_role FROM auth.users, unnest(ARRAY['admin','superadmin']) AS r
WHERE lower(email) = lower('SEU_EMAIL_AQUI')
ON CONFLICT DO NOTHING;

-- Somente super admin altera perfis admin/superadmin (SQL Editor/service role passa livre).
CREATE OR REPLACE FUNCTION public.guard_privileged_roles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE touches boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  touches := (TG_OP <> 'INSERT' AND OLD.role::text IN ('admin','superadmin'))
          OR (TG_OP <> 'DELETE' AND NEW.role::text IN ('admin','superadmin'));
  IF touches AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text = 'superadmin') THEN
    RAISE EXCEPTION 'Somente o super admin altera perfis de administrador';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS trg_guard_privileged_roles ON public.user_roles;
CREATE TRIGGER trg_guard_privileged_roles
BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
FOR EACH ROW EXECUTE FUNCTION public.guard_privileged_roles();
