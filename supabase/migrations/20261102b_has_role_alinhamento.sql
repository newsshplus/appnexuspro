-- ============================================================================
-- FASE 2 / ALINHAMENTO DE has_role ENTRE REPOSITÓRIO E PRODUÇÃO
-- Produção: has_role(role_name text)  (usada pelo types.ts e por políticas antigas, usa auth.uid()).
-- Repositório (migrations antigas): has_role(_user_id uuid, _role app_role).
-- Aqui as DUAS assinaturas passam a existir, ambas apoiadas em user_roles via app_has_role (sem depender do enum).
-- Idempotente; não remove nada que políticas antigas ainda referenciem.
-- ============================================================================

-- Autossuficiente: cria o helper de papéis caso a Fase 1 de segurança ainda não tenha sido aplicada (idempotente).
CREATE OR REPLACE FUNCTION public.app_has_role(_uid UUID, _role TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text = _role);
$$;
GRANT EXECUTE ON FUNCTION public.app_has_role(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_role(role_name TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_has_role(auth.uid(), role_name);
$$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.app_has_role(_user_id, _role);
$$;

-- Só cria a variante com o enum se o tipo existir (migrations antigas); mantém compatibilidade com chamadas tipadas.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typname = 'app_role') THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
      RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
      $b$ SELECT public.app_has_role(_user_id, _role::text); $b$ $f$;
  END IF;
END $$;

GRANT EXECUTE ON FUNCTION public.has_role(TEXT)       TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(UUID, TEXT) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.has_role(TEXT), public.has_role(UUID, TEXT) FROM anon;
NOTIFY pgrst, 'reload schema';
