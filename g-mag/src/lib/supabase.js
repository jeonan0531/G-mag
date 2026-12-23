import { createClient } from "@supabase/supabase-js";

const url = process.env.REACT_APP_SUPABASE_URL?.trim();
const anonKey = process.env.REACT_APP_SUPABASE_ANON_KEY?.trim();

function initializeSupabase() {
  if (!url || !anonKey) return null;
  try {
    return createClient(url, anonKey, { auth: { storageKey: "gmag-auth-token" } });
  } catch {
    // A malformed configuration must not prevent the static app from loading.
    return null;
  }
}

export const supabase = initializeSupabase();
export const isSupabaseConfigured = supabase !== null;
