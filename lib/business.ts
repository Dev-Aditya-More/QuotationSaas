// The signed-in business's profile: what goes on its documents and messages.

import { DEFAULT_QUOTE_TERMS, GENERAL_QUOTE_TERMS } from "@/lib/doc-calc";

export type Trade = "glass" | "interior" | "civil" | "general";

export type Business = {
  id: string;
  name: string;
  trade: Trade;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  logo: string | null;
  bank_account_name: string | null;
  bank_name: string | null;
  bank_account_no: string | null;
  bank_ifsc: string | null;
  upi_id: string | null;
  invoice_prefix: string;
  bill_prefix: string;
  quote_terms: string | null;
  uses_labour: boolean;
  uses_measurements: boolean;
};

const STATES: Record<string, string> = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman & Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};

/** "27-Maharashtra" from the first two digits of a GSTIN; "" when it can't be told. */
export function stateOf(gstin: string | null | undefined): string {
  const code = String(gstin ?? "").slice(0, 2);
  return STATES[code] ? `${code}-${STATES[code]}` : "";
}

/** Bank details as separate lines; empty when no account number is saved. */
export function bankLines(b: Business): string[] {
  if (!b.bank_account_no) return [];
  return [
    `Account Name: ${b.bank_account_name || b.name}`,
    b.bank_name ? `Bank: ${b.bank_name}` : "",
    `Account No.: ${b.bank_account_no}`,
    b.bank_ifsc ? `IFSC: ${b.bank_ifsc}` : "",
  ].filter(Boolean);
}

/** Who a scan-to-pay code pays: the UPI ID, else the bank account through NPCI's account@IFSC address, else nobody. */
export function upiPayee(b: Business): { pa: string; pn: string } | null {
  const pn = b.bank_account_name || b.name;
  if (b.upi_id) return { pa: b.upi_id, pn };
  if (b.bank_account_no && b.bank_ifsc) return { pa: `${b.bank_account_no}@${b.bank_ifsc}.ifsc.npci.upi`, pn };
  return null;
}

/** Terms a new quotation starts with. */
export function defaultQuoteTerms(b: Pick<Business, "quote_terms" | "trade">): string {
  return b.quote_terms?.trim() || (b.trade === "general" ? GENERAL_QUOTE_TERMS : DEFAULT_QUOTE_TERMS);
}

/** Puts the right prefix on a typed invoice number: "INV/2026/27-001" for GST, "BOS/…" for a bill of supply. */
export function invoiceNumber(typed: string, type: "GST" | "Non-GST", b: Pick<Business, "invoice_prefix" | "bill_prefix">): string {
  let base = typed.trim();
  for (const p of [b.invoice_prefix, b.bill_prefix]) {
    if (base.toUpperCase().startsWith(`${p}/`)) {
      base = base.slice(p.length + 1);
      break;
    }
  }
  return base ? `${type === "GST" ? b.invoice_prefix : b.bill_prefix}/${base}` : "";
}

let current: Business | null = null;
/**
 * The print templates run in the browser and read the profile from here. Never kept on the server: there, one
 * variable would be shared by every business's requests.
 */
export function setPrintBusiness(b: Business) {
  if (typeof window !== "undefined") current = b;
}
export function getPrintBusiness(): Business {
  if (!current) throw new Error("The business profile isn't loaded. Refresh the page and try again.");
  return current;
}
