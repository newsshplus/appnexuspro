import { useEffect, useCallback } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

const PAGE_LABELS: Record<string, string> = {
  "/": "Dashboard",
  "/war-room": "War Room",
  "/relatorios": "Vendas",
  "/metas": "Metas",
  "/pagamento": "Pagamento",
  "/fiscal": "Fiscal",
  "/transportadoras": "Transportadoras",
  "/clientes": "Clientes",
  "/configuracoes": "Configurações",
  "/admin": "Admin",
};

export const useActivityLog = () => {
  const { user } = useAuth();
  const location = useLocation();

  // Keep useEffect to maintain hook count — logging disabled
  useEffect(() => {}, [user, location.pathname]);

  const logAction = useCallback(async (action: string, details?: string, page?: string) => {
    if (!user) return;
    try {
      const { error } = await supabase.from("activity_logs" as any).insert({
        user_id: user.id,
        action,
        details,
        page: page || location.pathname,
      } as any);
      if (error) throw error;
    } catch (err) {
      console.error("Activity logging failed:", err);
    }
  }, [user, location.pathname]);

  return { logAction };
};
