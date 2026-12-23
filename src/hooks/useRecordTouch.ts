import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { codesOf, readTouch, touchDetails, type Known, type Touch } from "@/lib/intelligence/contacts";
import { CONTACT_ACTION, type How, type Lead, type Reason } from "../../supabase/functions/_shared/recovery";

/** Registra o contato para todas as análises. Guarda só códigos do cliente, nunca nome, e-mail ou telefone. */
export function useRecordTouch() {
  const { user } = useAuth(), client = useQueryClient();
  return useCallback(async (p: Known, analysis: string, how: How, reason?: Reason, until?: string, lead?: Lead) => {
    if (!user || (!lead && !codesOf(p).length)) return;
    const row = { user_id: user.id, action: CONTACT_ACTION, details: touchDetails(p, analysis, how, reason, until, lead), page: "/vendas" }, { error } = await (supabase as any).from("activity_logs").insert(row); if (error) throw error;
    const t = readTouch({ ...row, created_at: new Date().toISOString() }); if (t) client.setQueryData<Touch[]>(["touches", user.id], (l) => l && [t, ...l]);
    void client.invalidateQueries({ queryKey: ["recovery-contacts"] });
    // A lista do vendedor é calculada no servidor: só marca como antiga, sem recalcular a cada contato.
    void client.invalidateQueries({ queryKey: ["recovery-mine"], refetchType: "none" });
  }, [user, client]);
}
