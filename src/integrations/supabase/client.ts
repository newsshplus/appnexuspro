import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = "https://gonjjnkolsqudazdnqvz.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_cWLMdsbysxMg-ObAVvAOeg_yF9ue1GL";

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

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: resilientStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
