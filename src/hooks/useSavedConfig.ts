import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
async function read<T>(key: string, empty: T): Promise<T> {
  const { data, error } = await db.from("system_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw error;
  if (data?.value == null || data.value === "") return empty;
  // Conteúdo ilegível vira erro: tratar como vazio apagaria o que está salvo na próxima gravação.
  return typeof data.value === "string" ? JSON.parse(data.value) : data.value;
}

/** Configuração do dono guardada em system_settings (só administrador lê e grava). Nunca guardar dados de cliente aqui. */
export function useSavedConfig<T>(key: string, empty: T) {
  const client = useQueryClient(), queryKey = ["saved-config", key];
  const q = useQuery({ queryKey, staleTime: 60_000, retry: 1, queryFn: () => read(key, empty) });
  /** Relê antes de gravar, para não desfazer o que outra pessoa salvou enquanto a tela estava aberta. */
  const save = async (change: (current: T) => T) => {
    const value = JSON.stringify(change(await read(key, empty))), updated_at = new Date().toISOString();
    const up = await db.from("system_settings").update({ value, updated_at }).eq("key", key).select("key");
    if (up.error) throw up.error;
    if (!up.data?.length) { const add = await db.from("system_settings").insert({ key, value, updated_at }).select("key"); if (add.error) throw add.error; if (!add.data?.length) throw new Error("sem permissão para salvar"); }
    client.setQueryData(queryKey, JSON.parse(value));
  };
  return { value: q.data ?? empty, ready: q.isSuccess, loading: q.isLoading, failed: q.isError, save };
}
