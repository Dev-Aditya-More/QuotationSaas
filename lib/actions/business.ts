"use server";

import { cache } from "react";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/session-context";
import { GSTIN_RE } from "@/lib/doc-calc";
import type { Business } from "@/lib/business";

const COLS =
  "id, name, trade, phone, email, address, gstin, logo, bank_account_name, bank_name, bank_account_no, bank_ifsc, " +
  "upi_id, invoice_prefix, bill_prefix, quote_terms, uses_labour, uses_measurements";

/** The signed-in user's own business (row rules return no other). Read once per request. */
const load = cache(async (): Promise<Business> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("businesses").select(COLS).single();
  if (error) throw new Error(`Could not load the business profile: ${error.message}`);
  return data as unknown as Business;
});

export async function getBusiness(): Promise<Business> {
  return load();
}

export type ProfileState = { error: string | null; saved?: number };

export async function saveBusiness(_prev: ProfileState, form: FormData): Promise<ProfileState> {
  const get = (k: string) => String(form.get(k) ?? "").trim() || null;
  const upper = (k: string) => get(k)?.toUpperCase().replace(/\s/g, "") ?? null;
  const row = {
    name: get("name"),
    trade: get("trade"),
    phone: get("phone"),
    email: get("email"),
    address: get("address"),
    gstin: upper("gstin"),
    logo: get("logo"),
    bank_account_name: get("bank_account_name"),
    bank_name: get("bank_name"),
    bank_account_no: get("bank_account_no")?.replace(/\s/g, "") ?? null,
    bank_ifsc: upper("bank_ifsc"),
    upi_id: get("upi_id"),
    invoice_prefix: upper("invoice_prefix"),
    bill_prefix: upper("bill_prefix"),
    quote_terms: get("quote_terms")?.replace(/\r\n/g, "\n") ?? null,
    uses_labour: form.get("uses_labour") === "on",
    uses_measurements: form.get("uses_measurements") === "on",
  };
  if (!row.name || row.name.length > 120) return { error: "Enter your business name." };
  if (!["glass", "interior", "civil", "general"].includes(row.trade ?? "")) return { error: "Choose what your business does." };
  if (row.gstin && !GSTIN_RE.test(row.gstin)) return { error: "GSTIN must be exactly 15 letters and numbers." };
  if (row.bank_account_no && !/^\d{6,18}$/.test(row.bank_account_no)) return { error: "The bank account number should be 6 to 18 digits." };
  if (row.bank_ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(row.bank_ifsc)) return { error: "The IFSC should look like SBIN0001234." };
  if (row.upi_id && !/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(row.upi_id)) return { error: "The UPI ID should look like name@bank." };
  for (const p of [row.invoice_prefix, row.bill_prefix]) {
    if (!p || !/^[A-Z0-9-]{1,4}$/.test(p)) return { error: "Number prefixes need 1 to 4 letters or numbers." };
  }
  if (row.invoice_prefix === row.bill_prefix) return { error: "The two number prefixes must be different." };
  if (row.logo && row.logo.length > 200000) return { error: "That logo is too large. Try a simpler image." };

  const supabase = await createClient();
  const ctx = await getSessionContext(supabase);
  if (ctx?.role !== "owner") return { error: "Only the business owner can change this." };
  const { error } = await supabase.from("businesses").update(row).eq("id", ctx.business_id);
  if (error) return { error: "Couldn't save. Check the details and try again." };
  revalidatePath("/admin", "layout");
  return { error: null, saved: Date.now() };
}
