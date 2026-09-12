CREATE OR REPLACE FUNCTION public.has_role(role_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = role_name::public.app_role);
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.has_role(text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated, public;