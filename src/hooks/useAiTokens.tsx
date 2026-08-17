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
      // Call refresh function to auto-reset if new month
      await supabase.rpc("refresh_ai_tokens", { p_user_id: user.id });

      // Then read the record
      const { data, error } = await (supabase as any)
        .from("ai_tokens")
        .select("*")
        .eq("user_id", user.id)
        .single();

      if (error) throw error;

      if (data) {
        setTokenData(data as AiTokenData);
      } else {
        setTokenData(null);
      }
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

  const consumeToken = useCallback(async (isForcedExternalCheck?: boolean): Promise<boolean> => {
    // Read current session to check roles and model settings
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (!currentUser) return false;

    // Fetch user roles and system settings in parallel
    const [rolesRes, settingsRes] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", currentUser.id),
      supabase.from("system_settings").select("key, value").in("key", ["score_ai_model", "ai_model"])
    ]);

    const isAdmin = rolesRes.data?.some(r => r.role === "admin");
    const settings: Record<string, string> = {};
    settingsRes.data?.forEach(r => { settings[r.key] = r.value; });

    const currentModel = settings.score_ai_model || settings.ai_model || "";
    const isUsingExternalProvider = currentModel.startsWith("groq/") || currentModel.startsWith("grok/") || currentModel.includes("/"); 

    // Se for administrador OU estiver usando um provedor externo (Groq/Grok/etc), não consome tokens Lovable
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

    // Refresh first
    await supabase.rpc("refresh_ai_tokens", { p_user_id: user.id });

    // Re-read current value
    const { data: current } = await (supabase as any)
      .from("ai_tokens")
      .select("tokens_remaining")
      .eq("user_id", user.id)
      .single();

    if (!current || current.tokens_remaining <= 0) {
      toast({
        title: "Tokens de IA: 0 unidades",
        description: "Favor contactar o administrador para adicionar mais tokens.",
        variant: "destructive",
      });
      return false;
    }

    // Read current session to check roles and model settings
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (!currentUser) return false;

    // Fetch user roles and system settings in parallel
    const [rolesRes, settingsRes] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", currentUser.id),
      supabase.from("system_settings").select("key, value").in("key", ["score_ai_model", "ai_model"])
    ]);

    const isAdmin = rolesRes.data?.some(r => r.role === "admin");
    const settings: Record<string, string> = {};
    settingsRes.data?.forEach(r => { settings[r.key] = r.value; });

    const currentModel = settings.score_ai_model || settings.ai_model || "";
    const isUsingExternalProvider = currentModel.startsWith("groq/") || currentModel.startsWith("grok/") || currentModel.includes("/"); 
    // Basic logic: if it's not a known internal alias or starts with a provider/ slash, it's external config

    // Se for administrador OU estiver usando um provedor externo (Groq/Grok/etc), não consome tokens Lovable
    if (isAdmin || isUsingExternalProvider || isForcedExternalCheck) {
      setTokenData(prev => prev ? { ...prev, tokens_remaining: current.tokens_remaining } : null);
      return true;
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
