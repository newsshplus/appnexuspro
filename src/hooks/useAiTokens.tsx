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

  const consumeToken = useCallback(async (isForcedExternalCheck?: boolean, usedProviderOrModel?: string, cost: number = 1): Promise<boolean> => {
    // Read current session to check roles and model settings
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (!currentUser) return false;

    // Fetch user roles and system settings in parallel
    const [rolesRes, settingsRes] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", currentUser.id),
      supabase.from("system_settings").select("key, value").in("key", [
        "score_ai_model", "ai_model", 
        "route_images_provider", "route_copy_provider", "route_docs_provider", "route_complex_provider"
      ])
    ]);

    const isAdmin = rolesRes.data?.some(r => r.role === "admin");
    const settings: Record<string, string> = {};
    settingsRes.data?.forEach(r => { settings[r.key] = r.value; });

    const currentModel = usedProviderOrModel || settings.score_ai_model || settings.ai_model || "";
    
    // Expandido para reconhecer OpenRouter, 9Router e provedores personalizados
    const isUsingExternalProvider = 
      currentModel.startsWith("groq") || 
      currentModel.startsWith("grok") || 
      currentModel.startsWith("openrouter") || 
      currentModel.startsWith("9router") || 
      currentModel.includes("/") ||
      settings.route_images_provider === "9router" ||
      settings.route_images_provider === "openrouter" ||
      settings.route_images_provider === "generic";

    // Se for administrador OU estiver usando um provedor externo configurado na API Key, não consome tokens Lovable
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

    // Re-read current value
    const { data: current } = await (supabase as any)
      .from("ai_tokens")
      .select("tokens_remaining")
      .eq("user_id", user.id)
      .single();

    if (!current || current.tokens_remaining < cost) {
      toast({
        title: "Créditos de IA Insuficientes",
        description: `Esta operação requer ${cost} token(s). Você possui ${current?.tokens_remaining || 0} disponível(eis).`,
        variant: "destructive",
      });
      return false;
    }

    const { error } = await (supabase as any)
      .from("ai_tokens")
      .update({
        tokens_remaining: current.tokens_remaining - cost,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", user.id);

    if (error) {
      console.error("Error consuming AI token:", error);
      return false;
    }

    setTokenData(prev => prev ? { ...prev, tokens_remaining: current.tokens_remaining - cost } : null);
    return true;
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
