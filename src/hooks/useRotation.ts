import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import type { Deadline } from "../../supabase/functions/_shared/cart-pass";
import { drawReach } from "../../supabase/functions/_shared/draw";
import { AUTO_KEY, ROTATION_KEY, autoNote, readRotation, readSeen, type Rotation } from "../../supabase/functions/_shared/rotation";

const KEY = ["sales-rotation"];
/** Férias da equipe e prazo do repasse. Só o administrador lê e altera. */
export function useRotation() {
  const { isAdmin } = useAuth(), qc = useQueryClient(), q = useQuery({ queryKey: KEY, enabled: isAdmin, staleTime: 5 * 60_000, retry: 1, queryFn: () => readRotation(supabase) });
  const save = async (r: Rotation) => {
    const { error } = await (supabase as any).from("system_settings").upsert({ key: ROTATION_KEY, value: JSON.stringify(r) }, { onConflict: "key" }); if (error) throw error;
    qc.setQueryData(KEY, r); await Promise.all([["seller-pool"], ["cart-deadlines"], ["recovery-mine"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
  };
  return { rotation: q.data, failed: q.isError, retry: q.refetch, save };
}
/** Até quando cada carrinho sorteado fica com a pessoa: vendedor vê os dele, administrador vê todos. */
export function useDeadlines() {
  const { user } = useAuth();
  return useQuery({ queryKey: ["cart-deadlines", user?.id], enabled: !!user, staleTime: 60_000, retry: false, queryFn: async (): Promise<{ due: Record<string, Deadline>; /** Produto e dia em que voltou ao estoque. */ back: Record<string, string> }> => { const { data, error } = await supabase.functions.invoke("recovery-list", { body: { action: "deadlines" } }); if (error) throw new Error(await edgeErrorMessage(error)); return { due: data?.deadlines || {}, back: data?.back || {} }; } });
}
export async function readAuto() { const { data, error } = await (supabase as any).from("system_settings").select("value").eq("key", AUTO_KEY).limit(1); if (error) throw error; return autoNote(data?.[0]?.value); }
export const readLastSeen = () => readSeen(supabase);
/** Quem o sorteio alcança. Só o administrador consulta. */
export const readReach = (ids: string[] = []) => drawReach(supabase, ids);
