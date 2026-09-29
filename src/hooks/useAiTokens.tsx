import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { toast } from "./use-toast";

interface AiTokenData {
  id: string;
  user_id: string;
  analyses_per_day: number;
  tokens_remaining: number;
  month: number;
  year: number;
}

export function useAiTokens() {
  const { user } = useAuth();
  const [tokenData, setTokenData] = useState<AiTokenData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTokens = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      // Call refresh function to auto-reset if new month (ignore if function doesn't exist)
      try {
        await (supabase.rpc as any)("refresh_ai_tokens", { p_user_id: user.id });
      } catch (rpcErr: any) {
        // Function may not exist or fail with 403 - log but don't block token loading
        if (rpcErr?.message && !rpcErr.message.includes("403")) {
          console.warn("[useAiTokens] refresh_ai_tokens failed:", rpcErr.message);
        }
      }

      // Then read the record (this works even if refresh failed)
      const { data, error } = await (supabase as any)
        .from("ai_tokens")
        .select("*")
        .eq("user_id", user.id)
        .single();

      // Don't treat "no rows" as fatal - it means user has no token record yet
      if (error && error.code !== "PGRST116") throw error;

      setTokenData((data || null) as AiTokenData | null);
    } catch (err) {
      console.error("Error loading tokens:", err);
      setTokenData(null);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadTokens();
  }, [loadTokens]);

  const consumeToken = useCallback(async (isForcedExternalCheck?: boolean, usedProviderOrModel?: string): Promise<boolean> => {
    // Read current session safely
    let currentUser: any = null;
    try {
      const { data } = await supabase.auth.getUser();
      currentUser = data?.user;
    } catch (e) {
      console.warn("[useAiTokens] Error fetching user:", e);
    }
    if (!currentUser) return false;

    let isAdmin = false;
    const settings: Record<string, string> = {};

    // Fallback seguro usando Timeout na requisição para não travar a aplicação
    try {
      const fetchWithTimeout = <T,>(promise: Promise<T>, ms: number) => 
        Promise.race([
          promise,
          new Promise<T>((_, reject) => setTimeout(() => reject(new Error("Timeout fetching settings")), ms))
        ]);

      const [rolesRes, settingsRes] = await fetchWithTimeout(Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", currentUser.id),
        supabase.from("system_settings").select("key, value").in("key", [
          "score_ai_model", "ai_model", 
          "route_images_provider", "route_copy_provider", "route_docs_provider", "route_complex_provider"
        ])
      ]), 3000) as any;

      isAdmin = rolesRes?.data?.some((r: any) => r.role === "admin") ?? false;
      settingsRes?.data?.forEach((r: any) => { settings[r.key] = r.value; });
    } catch (fallbackError) {
      console.warn("[useAiTokens] Safe fallback applied due to timeout/error reading settings:", fallbackError);
      // Em caso de falha de conexão, continuamos a execução assumindo não-admin para que o token ainda seja validado normalmente
    }

    const currentModel = usedProviderOrModel || settings.score_ai_model || settings.ai_model || "";
    
    // Expande checagem validando se o model / provider está configurado como externo para evitar debito indevido
    const isExternalProvider = (modelString: string) => {
      const lowered = modelString.toLowerCase();
      return lowered.startsWith("groq") || 
             lowered.startsWith("grok") || 
             lowered.startsWith("openrouter") || 
             lowered.startsWith("9router") || 
             lowered.includes("/");
    };

    const isUsingExternalProvider = isExternalProvider(currentModel);

    // Se for administrador OU estiver usando um provedor externo/personalizado, isenta o uso do token interno da Lovable
    if (isAdmin || isUsingExternalProvider || isForcedExternalCheck) {
      if (tokenData) {
        setTokenData(prev => prev ? { ...prev, tokens_remaining: prev.tokens_remaining } : null);
      }
      return true;
    }

    if (!user || !tokenData) {
      toast({
        title: "Tokens de IA não configurados",
        description: "Solicite ao administrador para configurar seus tokens de IA.",
        variant: "destructive",
      });
      return false;
    }

    // Refresh first (ignore errors - table may be fine even if RPC fails)
    try {
      await (supabase.rpc as any)("refresh_ai_tokens", { p_user_id: user.id });
    } catch (rpcErr: any) {
      if (rpcErr?.message && !rpcErr.message.includes("403")) {
        console.warn("[useAiTokens] refresh_ai_tokens failed:", rpcErr.message);
      }
    }

    try {
      // Re-read current value
      const { data: current } = await (supabase as any)
        .from("ai_tokens")
        .select("tokens_remaining")
        .eq("user_id", user.id)
        .single();

      if (!current || current.tokens_remaining <= 0) {
        toast({
          title: "Tokens de IA esgotados",
          description: "Você atingiu o limite mensal. Favor contactar o administrador para adicionar mais tokens.",
          variant: "destructive",
        });
        return false;
      }

      const { error } = await (supabase as any)
        .from("ai_tokens")
        .update({
          tokens_remaining: current.tokens_remaining - 1,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", user.id);

      if (error) {
        console.error("Error consuming AI token:", error);
        return false;
      }

      setTokenData(prev => prev ? { ...prev, tokens_remaining: current.tokens_remaining - 1 } : null);
      return true;
    } catch (updateErr) {
      console.error("Error reading/updating token:", updateErr);
      return false;
    }
  }, [user, tokenData]);

  return {
    tokenData,
    loading,
    consumeToken,
    refreshTokens: loadTokens,
    hasTokens: (tokenData?.tokens_remaining ?? 0) > 0,
    tokensRemaining: tokenData?.tokens_remaining ?? 0,
  };
}
