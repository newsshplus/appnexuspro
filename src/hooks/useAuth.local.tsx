import { useState, useEffect, createContext, useContext, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

interface SellerAssignment {
  seller_name: string;
  category_ids: string[];
}

interface User {
  id: string;
  email: string;
  user_metadata?: {
    full_name?: string;
  };
}

interface Session {
  user: User;
  access_token: string;
}

interface SellerAssignmentData {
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
  sellerAssignment: SellerAssignmentData | null;
  menuPermissions: Record<string, boolean>;
  canUpload: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  accessReady: false,
  isAdmin: false,
  isFinanceiro: false,
  sellerAssignment: null,
  menuPermissions: {},
  canUpload: false,
  signOut: async () => {},
});

function getCachedUser(): User | null {
  try {
    const raw = localStorage.getItem("nexuspro_local_auth");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.user) return parsed.user;
    }
    const raw2 = localStorage.getItem("nexuspro_session");
    if (raw2) {
      const parsed = JSON.parse(raw2);
      if (parsed.user) return parsed.user;
    }
  } catch {}
  return null;
}

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const cachedUser = getCachedUser();
  const [user, setUser] = useState<User | null>(cachedUser);
  const [session, setSession] = useState<Session | null>(() => {
    return cachedUser ? { user: cachedUser, access_token: "local-token" } : null;
  });
  const [loading, setLoading] = useState(false);
  const [accessReady, setAccessReady] = useState(true);
  const [isAdmin, setIsAdmin] = useState(true);
  const [isFinanceiro, setIsFinanceiro] = useState(true);
  const [sellerAssignment, setSellerAssignment] = useState<SellerAssignmentData | null>(null);
  const [menuPermissions, setMenuPermissions] = useState<Record<string, boolean>>({
    can_upload: true,
  });

  const loadUserData = useCallback(async (userId: string) => {
    try {
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);

      // Local mode: always admin. Only upgrade role info, never downgrade to false.
      if (roles?.some(r => r.role === "admin")) setIsAdmin(true);
      if (roles?.some(r => r.role === "financeiro")) setIsFinanceiro(true);

      const { data: assignments } = await supabase
        .from("seller_assignments")
        .select("seller_name, category_id")
        .eq("user_id", userId);

      if (assignments && assignments.length > 0) {
        setSellerAssignment({
          seller_name: assignments[0].seller_name,
          category_ids: assignments.map(a => a.category_id).filter(Boolean) as string[],
        });
      }

      const { data: perms } = await supabase
        .from("user_menu_permissions")
        .select("menu_key, allowed")
        .eq("user_id", userId);

      const permMap: Record<string, boolean> = {};
      perms?.forEach(p => { permMap[p.menu_key] = p.allowed; });
      setMenuPermissions(prev => ({ ...prev, ...permMap }));
    } catch (error) {
      console.error("Error loading user data:", error);
    }
  }, []);

  useEffect(() => {
    const u = getCachedUser();
    if (u) {
      loadUserData(u.id).catch(() => {});
    }
  }, [loadUserData]);

  const signOut = async () => {
    localStorage.removeItem("nexuspro_session");
    localStorage.removeItem("nexuspro_local_auth");
    try { await supabase.auth.signOut(); } catch {}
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
