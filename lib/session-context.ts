import type { SupabaseClient } from "@supabase/supabase-js";

export type SessionContext = {
  business_id: string;
  role: "owner" | "staff";
  /** Changes whenever the PIN does; null when no PIN is set. */
  pin_version: string | null;
};

/** The signed-in user's business and role, from the database. null = signed in but no business yet. */
export async function getSessionContext(supabase: SupabaseClient): Promise<SessionContext | null> {
  const { data, error } = await supabase.rpc("session_context");
  if (error) throw new Error(`Could not load the business: ${error.message}`);
  return (data as SessionContext | null) ?? null;
}

/** Only ever redirect inside the app, never to an address someone put in a link. */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/admin(?:[/?][^\\]*)?$/.test(next) ? next : "/admin";
}
