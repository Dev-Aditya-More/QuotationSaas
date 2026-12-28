import { todayIST } from "@/lib/today";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/session-context";
import { currentUserEmail } from "@/lib/actions/audit-helper";

const TABLES = [
  "businesses",
  "print_settings",
  "financial_years",
  "clients",
  "labourers",
  "vendors",
  "projects",
  "client_work",
  "client_payments",
  "labour_work",
  "labour_payments",
  "vendor_bills",
  "vendor_payments",
  "quotations",
  "estimates",
  "gst_invoices",
  "item_catalog",
  "measurements",
  "measurement_items",
  "measurement_estimate_links",
] as const;

const PAGE = 1000; // the most rows Supabase returns at once

/** Full backup of the caller's own business as one JSON file. Owner only. A backup that isn't complete is an error. */
export async function GET() {
  const supabase = await createClient();
  const ctx = await getSessionContext(supabase);
  if (!ctx) return new Response("Please sign in.", { status: 401 });
  if (ctx.role !== "owner") return new Response("Only the business owner can download a backup.", { status: 403 });

  const backup: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    exportedBy: await currentUserEmail(supabase),
  };
  for (const table of TABLES) {
    const key = table === "print_settings" ? "business_id" : "id";
    const rows: unknown[] = [];
    for (;;) {
      const { data, error } = await supabase.from(table).select("*").order(key).range(rows.length, rows.length + PAGE - 1);
      if (error) {
        console.error("backup", table, error);
        return new Response("The backup could not be completed. Please try again.", { status: 500 });
      }
      rows.push(...data);
      if (data.length < PAGE) break;
    }
    backup[table] = rows;
  }

  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="backup_${todayIST()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
