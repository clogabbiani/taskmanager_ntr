import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serviceRoleKey } from "@/lib/server-env";

/**
 * Supabase client with the SERVICE ROLE key: it bypasses RLS and sees every
 * workspace. CLAUDE.md §3.5 allows it only for the import script, webhooks and
 * the email job: in this app that means the cron routes under src/app/api/cron
 * and the modules they call. Never import it from code that serves a user
 * request or reaches the browser (tests/admin-client.test.ts enforces it).
 */
export function createAdminClient(): SupabaseClient {
  return createClient(publicEnv().supabaseUrl, serviceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
