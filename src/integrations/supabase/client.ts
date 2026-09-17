import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { brokeredPreviewStorage } from './previewAuthStorage';

// Local development: use local API server that emulates Supabase
// Cloud: use VITE_SUPABASE_URL from .env
const isLocal = import.meta.env.VITE_LOCAL_MODE === 'true';
const url = isLocal
  ? (import.meta.env.VITE_LOCAL_API_URL || 'http://localhost:54321')
  : import.meta.env.VITE_SUPABASE_URL;
const key = isLocal
  ? 'local-dev-key'
  : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url) {
  console.error("Supabase credentials missing. Check environment variables.");
}

export const SUPABASE_URL = url || "";
export const SUPABASE_PUBLISHABLE_KEY = key || "";

// Standard Supabase client instance
export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: brokeredPreviewStorage(),
    persistSession: true,
    autoRefreshToken: !isLocal,
  }
});
