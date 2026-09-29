import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type FlagKey = "enable_ai_insights" | "enable_whatsapp_integration" | "enable_audit_tools";

const FLAG_KEYS: FlagKey[] = ["enable_ai_insights", "enable_whatsapp_integration", "enable_audit_tools"];

export function useFeatureFlags() {
  const [flags, setFlags] = useState<Record<FlagKey, boolean>>({
    enable_ai_insights: false,
    enable_whatsapp_integration: false,
    enable_audit_tools: false,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadFlags = async () => {
      const { data } = await (supabase as any)
        .from("system_settings")
        .select("key, value")
        .in("key", FLAG_KEYS);
      if (data) {
        setFlags((prev) => {
          const updated: Record<FlagKey, boolean> = { ...prev };
          data.forEach((item: { key: string; value: string }) => {
            if (FLAG_KEYS.includes(item.key as FlagKey)) {
              updated[item.key as FlagKey] = item.value === "true";
            }
          });
          return updated;
        });
      }
      setLoading(false);
    };
    loadFlags();
  }, []);

  // Precisa ser estável: páginas colocam isEnabled em useEffect, e uma função
  // nova a cada render fazia o effect reexecutar em laco infinito.
  const isEnabled = useCallback((key: FlagKey): boolean => flags[key] ?? false, [flags]);

  return { flags, isEnabled, loading };
}
