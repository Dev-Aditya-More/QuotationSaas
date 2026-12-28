"use server";

import { createClient } from "@/lib/supabase/server";
import { getBusiness } from "@/lib/actions/business";
import { listClients } from "@/lib/actions/clients";
import { listLabourers } from "@/lib/actions/labour";
import { listVendors } from "@/lib/actions/vendors";

export type LastTxn = {
  kind: "due" | "received" | "paid" | "refund";
  amount: number;
  note: string | null;
  date: string;
};

export type WhatsappContact = {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  category: "Client" | "Labour" | "Vendor";
  lastTxn?: LastTxn | null;
  /** Signature used in the message: the business name. */
  brand: string;
};

export type ContactContext = {
  last: Record<string, LastTxn>;
  brand: string;
};

/** What the WhatsApp wording depends on: each party's most recent transaction, and the name to sign with. */
export async function getContactContext(): Promise<ContactContext> {
  const supabase = await createClient();
  const [latest, business] = await Promise.all([
    // One row per party (view) - no need to scan the whole history.
    supabase.from("party_last_txn").select("kind, entity_id, amount, txn_date, is_refund, note"),
    getBusiness(),
  ]);

  const last: Record<string, LastTxn> = {};
  for (const t of (latest.data ?? []) as {
    kind: string;
    entity_id: string;
    amount: number;
    txn_date: string;
    is_refund?: boolean;
    note?: string | null;
  }[]) {
    if (last[t.entity_id]) continue;
    const isPayment = t.kind.endsWith("_payment");
    const kind: LastTxn["kind"] = t.is_refund
      ? "refund"
      : isPayment
      ? t.kind === "client_payment"
        ? "received"
        : "paid"
      : "due";
    last[t.entity_id] = { kind, amount: Number(t.amount), note: t.note ?? null, date: t.txn_date };
  }

  return { last, brand: business.name };
}

export async function listWhatsappContacts(): Promise<WhatsappContact[]> {
  const [clients, labourers, vendors, ctx] = await Promise.all([
    listClients(),
    listLabourers(),
    listVendors(),
    getContactContext(),
  ]);

  return [
    ...clients.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      balance: c.balance,
      category: "Client" as const,
      lastTxn: ctx.last[c.id] ?? null,
      brand: ctx.brand,
    })),
    ...labourers.map((l) => ({
      id: l.id,
      name: l.name,
      phone: l.phone,
      balance: l.balance,
      category: "Labour" as const,
      lastTxn: ctx.last[l.id] ?? null,
      brand: ctx.brand,
    })),
    ...vendors.map((v) => ({
      id: v.id,
      name: v.name,
      phone: v.phone,
      balance: v.balance,
      category: "Vendor" as const,
      lastTxn: ctx.last[v.id] ?? null,
      brand: ctx.brand,
    })),
  ];
}
