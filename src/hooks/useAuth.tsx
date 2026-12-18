import { useState, useEffect, createContext, useContext, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";
import { getMenuPermissionKeys, isMenuPathAllowed } from "@/lib/menu-access";

interface SellerAssignment {
  seller_name: string;
  category_ids: string[];
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  accessReady: boolean;
  isAdmin: boolean;
  isFinanceiro: boolean;
  isGerente: boolean;
  isMarketing: boolean;
  /** Dono do sistema: único que gere administradores, chaves/integrações e sincroniza a planilha. */
  isSuperAdmin: boolean;
  /** Admin e gerente enxergam o sistema todo (admin ainda tem as áreas exclusivas de administração). */
  hasFullAccess: boolean;
  canAccessPath: (path: string) => boolean;
  sellerAssignment: SellerAssignment | null;
  menuPermissions: Record<string, boolean>;
  canUpload: boolean;
  canAudit: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null, session: null, loading: true, accessReady: false, isAdmin: false, isFinanceiro: false, isGerente: false, isMarketing: false, isSuperAdmin: false, hasFullAccess: false, canAccessPath: () => false, sellerAssignment: null, menuPermissions: {}, canUpload: false, canAudit: false, signOut: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessReady, setAccessReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isFinanceiro, setIsFinanceiro] = useState(false);
  const [isGerente, setIsGerente] = useState(false);
  const [isMarketing, setIsMarketing] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [sellerAssignment, setSellerAssignment] = useState<SellerAssignment | null>(null);
  const [menuPermissions, setMenuPermissions] = useState<Record<string, boolean>>({});

  const loadUserData = useCallback(async (currentUser: User) => {
    // Limpa qualquer autorização anterior antes de carregar a sessão actual.
    // Se alguma consulta falhar, o utilizador fica sem privilégios até nova validação.
    setIsAdmin(false);
    setIsFinanceiro(false); setIsGerente(false); setIsMarketing(false); setIsSuperAdmin(false);
    setSellerAssignment(null);
    setMenuPermissions({});

    try {
      const userId = currentUser.id;
      const [rolesResult, assignmentsResult, permissionsResult] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", userId),
        supabase.from("seller_assignments").select("seller_name, category_id").eq("user_id", userId),
        supabase.from("user_menu_permissions").select("menu_key, allowed").eq("user_id", userId),
      ]);

      if (rolesResult.error) throw rolesResult.error;
      if (assignmentsResult.error) throw assignmentsResult.error;
      if (permissionsResult.error) throw permissionsResult.error;

      const superAdmin = rolesResult.data?.some(r => (r.role as string) === "superadmin") || false;
      const admin = superAdmin || rolesResult.data?.some(r => r.role === "admin") || false;
      const financeiro = rolesResult.data?.some(r => (r.role as string) === "financeiro") || false;
      const gerente = rolesResult.data?.some(r => (r.role as string) === "gerente") || false;
      const marketing = rolesResult.data?.some(r => (r.role as string) === "marketing") || false;
      const assignments = assignmentsResult.data || [];
      const permissions: Record<string, boolean> = {};
      permissionsResult.data?.forEach(p => { permissions[p.menu_key] = p.allowed; });

      // Só publica permissões depois de todas as consultas terem sido validadas.
      setIsAdmin(admin);
      setIsFinanceiro(financeiro);
      setIsSuperAdmin(superAdmin);
      setIsGerente(gerente);
      setIsMarketing(marketing && !admin && !gerente);
      setSellerAssignment(assignments.length > 0 ? {
        seller_name: assignments[0].seller_name,
        category_ids: assignments.map(a => a.category_id).filter(Boolean) as string[],
      } : null);
      setMenuPermissions(permissions);
    } catch (error) {
      console.error("[auth] Não foi possível validar as permissões do utilizador:", error);
      // Falha de leitura nunca concede acesso administrativo ou permissões por defeito.
      setIsAdmin(false);
      setIsFinanceiro(false);
      setIsGerente(false);
      setIsMarketing(false);
      setIsSuperAdmin(false);
      setSellerAssignment(null);
      setMenuPermissions({});
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    let currentUserId: string | null = null;

    const applySession = (nextSession: Session | null) => {
      if (!mounted) return;
      // Mesmo usuário (ex.: ao voltar para a aba o Supabase reemite SIGNED_IN/TOKEN_REFRESHED):
      // só atualiza o token, sem zerar permissões nem desmontar a tela atual.
      if (nextSession?.user && nextSession.user.id === currentUserId) {
        setSession(nextSession);
        return;
      }
      currentUserId = nextSession?.user?.id ?? null;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);

      if (nextSession?.user) {
        setAccessReady(false);
        setIsAdmin(false);
        setIsFinanceiro(false); setIsGerente(false); setIsMarketing(false); setIsSuperAdmin(false);
        setSellerAssignment(null);
        setMenuPermissions({});
        void loadUserData(nextSession.user).finally(() => {
          if (mounted) setAccessReady(true);
        });
      } else {
        setIsAdmin(false);
        setIsFinanceiro(false); setIsGerente(false); setIsMarketing(false); setIsSuperAdmin(false);
        setSellerAssignment(null);
        setMenuPermissions({});
        setAccessReady(true);
      }
    };

    // 1. Restaura sessão salva IMEDIATAMENTE antes do listener para evitar atrasos
    supabase.auth.getSession().then(({ data: { session: restored } }) => {
      if (mounted) applySession(restored);
    }).catch((err) => {
      console.warn("[auth] falha ao restaurar sessão inicial", err);
    });

    // 2. Listener para eventos de autenticação
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      applySession(nextSession);
    });

    // 3. Failsafe: nunca deixa a tela presa no loader (reduzido para 4s para maior agilidade)
    const failsafe = window.setTimeout(() => {
      if (mounted && loading) {
        setLoading(false);
      }
    }, 4000);

    return () => {
      mounted = false;
      window.clearTimeout(failsafe);
      subscription.unsubscribe();
    };
  }, [loadUserData]);


  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setIsAdmin(false);
    setIsFinanceiro(false);
    setIsGerente(false);
    setIsMarketing(false);
    setIsSuperAdmin(false);
    setSellerAssignment(null);
    setMenuPermissions({});
    setAccessReady(true);
  };

  const hasFullAccess = isAdmin || isGerente;
  // Só o super admin (ou quem ele liberar com a permissão Upload) sincroniza/importa planilhas.
  const canUpload = isSuperAdmin || menuPermissions["can_upload"] === true;
  const canAudit = hasFullAccess || menuPermissions["can_audit_orders"] === true;
  const canAccessPath = (path: string) => {
    if (!isSuperAdmin && (path.startsWith("/admin?tab=configuracoes") || path.startsWith("/admin?tab=whatsapp"))) return false;
    if (getMenuPermissionKeys(path).includes("can_upload")) return canUpload;
    return hasFullAccess || isMenuPathAllowed(path, menuPermissions, canUpload, isMarketing);
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, accessReady, isAdmin, isFinanceiro, isGerente, isMarketing, isSuperAdmin, hasFullAccess, canAccessPath, sellerAssignment, menuPermissions, canUpload, canAudit, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
