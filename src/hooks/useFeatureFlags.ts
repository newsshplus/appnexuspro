import { useEffect, useState } from "react";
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
        const updated: Record<FlagKey, boolean> = { ...flags };
        data.forEach((item: { key: string; value: string }) => {
          if (FLAG_KEYS.includes(item.key as FlagKey)) {
            updated[item.key as FlagKey] = item.value === "true";
          }
        });
        setFlags(updated);
      }
      setLoading(false);
    };
    loadFlags();
  }, []);

  const isEnabled = (key: FlagKey): boolean => flags[key] ?? false;

  return { flags, isEnabled, loading };
}
