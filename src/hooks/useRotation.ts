import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { ROTATION_KEY, readRotation, type Rotation } from "../../supabase/functions/_shared/rotation";

const KEY = ["sales-rotation"];
/** Férias da equipe e prazo do repasse. Só o administrador lê e altera. */
export function useRotation() {
  const { isAdmin } = useAuth(), qc = useQueryClient(), q = useQuery({ queryKey: KEY, enabled: isAdmin, staleTime: 5 * 60_000, retry: 1, queryFn: () => readRotation(supabase) });
  const save = async (r: Rotation) => {
    const { error } = await (supabase as any).from("system_settings").upsert({ key: ROTATION_KEY, value: JSON.stringify(r) }, { onConflict: "key" }); if (error) throw error;
    qc.setQueryData(KEY, r); await qc.invalidateQueries({ queryKey: ["seller-pool"] });
  };
  return { rotation: q.data, failed: q.isError, retry: q.refetch, save };
}
