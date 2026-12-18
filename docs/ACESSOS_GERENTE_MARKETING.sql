-- Perfis de acesso: Gerente (vê todo o sistema e todos os vendedores) e Marketing (menus escolhidos pelo admin).
-- Idempotente. Rode no SQL Editor do banco do NexusPro (sbnexuspro).

ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'financeiro';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'gerente';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'marketing';

-- Se o isolamento por vendedor (nexus_*) já estiver instalado, o gerente passa a ler vendas/pedidos de todos.
-- Comparação por texto (role::text) para não usar o novo valor do enum na mesma transação.
DO $do$
BEGIN
  IF to_regprocedure('public.nexus_can_audit(uuid)') IS NOT NULL THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.nexus_can_audit(_uid UUID)
      RETURNS BOOLEAN
      LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = public
      AS $$
        SELECT _uid IS NOT NULL
           AND _uid = auth.uid()
           AND (
             EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role::text IN ('admin', 'gerente'))
             OR EXISTS (
               SELECT 1 FROM public.user_menu_permissions
                WHERE user_id = _uid AND menu_key = 'can_audit_orders' AND allowed IS TRUE
             )
           );
      $$
    $f$;
  END IF;
END
$do$;
