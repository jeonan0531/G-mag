import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { createHandler } from "./handler.ts";

const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const key = secrets.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!key) throw new Error("Missing Supabase server key");

const client = createClient(Deno.env.get("SUPABASE_URL")!, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

Deno.serve(createHandler(client, Deno.env.get("GMAG_ALLOWED_ORIGINS")));
