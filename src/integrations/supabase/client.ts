import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/integrations/supabase/config";

// Self-hosted Supabase — sbnexuspro.nextsolutions.pt
// URL e chave vêm de ./config (env var com fallback explícito), evitando que o
// build de produção fique sem endpoint e quebre todas as chamadas de Edge Function.
const supabaseUrl = SUPABASE_URL;
const supabasePublishableKey = SUPABASE_ANON_KEY;
const memory = new Map<string, string>();
const resilientStorage = {
  getItem(key: string) {
    try { return window.localStorage.getItem(key); } catch { return memory.get(key) ?? null; }
  },
  setItem(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { memory.set(key, value); }
  },
  removeItem(key: string) {
    try { window.localStorage.removeItem(key); } catch { memory.delete(key); }
  },
};

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    storage: resilientStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
