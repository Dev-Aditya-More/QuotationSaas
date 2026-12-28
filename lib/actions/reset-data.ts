"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/**
 * Deletes the business's parties, ledger entries, projects and documents. The database checks that the caller is
 * the owner and does it in one transaction. Financial years, PIN, dropdown lists and logins are kept.
 */
export async function resetAllData(confirmation: string): Promise<{ ok: boolean; error?: string }> {
  if (confirmation.trim() !== "DELETE ALL") return { ok: false, error: 'Type "DELETE ALL" to confirm.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reset_business_data");
  if (error) return { ok: false, error: /Only the owner/.test(error.message) ? error.message : "Could not delete the data. Nothing was changed." };
  revalidatePath("/admin", "layout");
  return { ok: true };
}
