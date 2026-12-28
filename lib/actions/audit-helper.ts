import type { SupabaseClient } from "@supabase/supabase-js";

export async function currentUserEmail(supabase: SupabaseClient): Promise<string | null> {
  // getClaims verifies the JWT signature locally (no network round trip) when the project uses signing keys.
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email;
  return typeof email === "string" ? email : null;
}

/** Inserts row(s), adding any `extra` columns. Throws on failure, so nothing is ever saved half. */
export async function insertWithActor(
  supabase: SupabaseClient,
  table: string,
  rows: Record<string, unknown> | Record<string, unknown>[],
  actorEmail: string | null,
  extra?: Record<string, unknown>
): Promise<{ data: { id: string }[] | null }> {
  const full = (row: Record<string, unknown>) => ({ ...row, ...extra, ...(actorEmail ? { created_by: actorEmail } : {}) });
  const { data, error } = await supabase.from(table).insert(Array.isArray(rows) ? rows.map(full) : full(rows)).select("id");
  if (error) throw error;
  return { data };
}

/** Updates one row. Throws on failure, also when the row doesn't exist (or belongs to another business). */
export async function updateSafely(
  supabase: SupabaseClient,
  table: string,
  id: string,
  row: Record<string, unknown>,
  extra?: Record<string, unknown>
) {
  const { data, error } = await supabase.from(table).update({ ...row, ...extra }).eq("id", id).select("id");
  if (error) throw error;
  if (!data.length) throw new Error("This entry no longer exists. Refresh the page.");
}
