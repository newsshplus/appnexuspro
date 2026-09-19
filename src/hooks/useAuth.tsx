import { useState, useEffect, createContext, useContext, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";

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
  sellerAssignment: SellerAssignment | null;
  menuPermissions: Record<string, boolean>;
  canUpload: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null, session: null, loading: true, accessReady: false, isAdmin: false, isFinanceiro: false, sellerAssignment: null, menuPermissions: {}, canUpload: false, signOut: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessReady, setAccessReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isFinanceiro, setIsFinanceiro] = useState(false);
  const [sellerAssignment, setSellerAssignment] = useState<SellerAssignment | null>(null);
  const [menuPermissions, setMenuPermissions] = useState<Record<string, boolean>>({});

  const currentTokenRef = useRef<string | null | undefined>(undefined);

  const loadUserData = useCallback(async (currentUser: User) => {
    try {
      const userId = currentUser.id;
      // Check roles
      const { data: roles, error: rolesError } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      
      if (rolesError) throw rolesError;

      const admin = roles?.some(r => r.role === "admin") || false;
      const financeiro = roles?.some(r => r.role === "financeiro") || false;
      setIsAdmin(admin);
      setIsFinanceiro(financeiro);

      // Load seller assignments (multiple categories)
      const { data: assignments, error: assignmentsError } = await supabase
        .from("seller_assignments")
        .select("seller_name, category_id")
        .eq("user_id", userId);
      
      if (assignmentsError) throw assignmentsError;

      if (assignments && assignments.length > 0) {
        setSellerAssignment({
          seller_name: assignments[0].seller_name,
          category_ids: assignments.map(a => a.category_id).filter(Boolean) as string[],
        });
      } else {
        setSellerAssignment(null);
      }

      // Load menu permissions
      const { data: perms, error: permsError } = await supabase
        .from("user_menu_permissions")
        .select("menu_key, allowed")
        .eq("user_id", userId);
      
      if (permsError) throw permsError;

      const permMap: Record<string, boolean> = {};
      perms?.forEach(p => { permMap[p.menu_key] = p.allowed; });
      setMenuPermissions(permMap);
    } catch (error: any) {
      console.error("Error loading user data:", error);
      // Fallback temporário para o admin caso as tabelas do banco recém-conectado ainda não existam
      const errorMsg = error?.message?.toLowerCase() || String(error).toLowerCase();
      if (errorMsg.includes("schema") || errorMsg.includes("relation") || errorMsg.includes("does not exist")) {
        if (currentUser.email === "naf.dpj@gmail.com") {
          console.warn("Fallback admin access granted for", currentUser.email);
          setIsAdmin(true);
          setMenuPermissions(prev => ({ ...prev, can_upload: true }));
        }
      }
    } finally {
      // Garante que o acesso seja liberado independentemente do resultado
      setAccessReady(true);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const abortCtrl = new AbortController();

    const applySession = (nextSession: Session | null) => {
      if (abortCtrl.signal.aborted) return;
      
      const newToken = nextSession?.access_token ?? null;
      if (currentTokenRef.current === newToken) {
        setLoading(false); // [Fix] Garante que loading vira false mesmo em retornos antecipados
        return;
      }
      currentTokenRef.current = newToken;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);

      if (nextSession?.user) {
        setAccessReady(false);
        void loadUserData(nextSession.user);
      } else {
        setIsAdmin(false);
        setIsFinanceiro(false);
        setSellerAssignment(null);
        setMenuPermissions({});
        setAccessReady(true);
      }
    };

    const load = async () => {
      if (abortCtrl.signal.aborted) return;
      try {
        const { data: { session: restored }, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (abortCtrl.signal.aborted) return;
        applySession(restored ?? null);
      } catch (err) {
        if (!abortCtrl.signal.aborted) {
          console.warn("[auth] falha ao restaurar sessão inicial", err);
          setLoading(false);
          setAccessReady(true);
        }
      } finally {
        if (!abortCtrl.signal.aborted) {
          setLoading(false);
        }
      }
    };
    void load();

    // Listener para eventos de autenticação
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!abortCtrl.signal.aborted) applySession(nextSession);
    });

    // Failsafe: nunca deixa a tela presa no loader
    const failsafe = window.setTimeout(() => {
      if (!abortCtrl.signal.aborted) {
        setLoading(false);
        setAccessReady(true);
      }
    }, 4000);

    return () => {
      abortCtrl.abort();
      window.clearTimeout(failsafe);
      subscription.unsubscribe();
    };
  }, [loadUserData]);


  const signOut = async () => {
    await supabase.auth.signOut();
    currentTokenRef.current = null;
    setUser(null);
    setSession(null);
    setIsAdmin(false);
    setIsFinanceiro(false);
    setSellerAssignment(null);
    setMenuPermissions({});
    setAccessReady(true);
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, accessReady, isAdmin, isFinanceiro, sellerAssignment, menuPermissions, canUpload: isAdmin || (menuPermissions["can_upload"] === true), signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
