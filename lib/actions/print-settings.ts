"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { currentUserEmail } from "@/lib/actions/audit-helper";
import { getSessionContext } from "@/lib/session-context";
import { DEFAULT_PRINT_THEME, normalizeTheme, type PrintTheme } from "@/lib/print/theme";

/** The business's saved print look; the built-in default when nothing is saved yet. Row rules pick the right business. */
export async function getPrintTheme(): Promise<PrintTheme> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("print_settings")
    .select("invoice_layout, accent, accent2, invoice_toggles")
    .maybeSingle();
  if (!data) return DEFAULT_PRINT_THEME;
  return normalizeTheme({
    invoiceLayout: data.invoice_layout,
    accent: data.accent,
    accent2: data.accent2,
    invoice: data.invoice_toggles,
  });
}

export async function savePrintTheme(input: PrintTheme): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const ctx = await getSessionContext(supabase);
  if (ctx?.role !== "owner") return { ok: false, error: "Only the business owner can change the print look." };
  const t = normalizeTheme(input);
  const { error } = await supabase.from("print_settings").upsert({
    business_id: ctx.business_id,
    invoice_layout: t.invoiceLayout,
    accent: t.accent,
    accent2: t.accent2,
    invoice_toggles: t.invoice,
    updated_at: new Date().toISOString(),
    updated_by: await currentUserEmail(supabase),
  });
  if (error) return { ok: false, error: "Couldn't save. Please try again." };
  revalidatePath("/admin", "layout");
  return { ok: true };
}
