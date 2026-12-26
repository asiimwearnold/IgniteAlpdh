import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv, getServerSupabaseEnv } from "@/lib/supabase/env";

export function createSupabaseAdminClient() {
  const { url } = getPublicSupabaseEnv();
  const { serviceRoleKey } = getServerSupabaseEnv();
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
