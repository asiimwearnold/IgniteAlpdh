import { isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";

/** Tells "you are signed out" apart from "the sign-in service could not be reached". */
export async function readSession(supabase: SupabaseClient) {
  const { data: { user }, error } = await supabase.auth.getUser();
  const unreachable = Boolean(error && (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500 || error.status === 429));
  // A missing session is normal for visitors; anything else is worth seeing in the terminal.
  if (error && error.name !== "AuthSessionMissingError") console.error(`[auth] ${error.name} status=${error.status ?? "none"} code=${error.code ?? "none"}`);
  return { user, unreachable };
}
