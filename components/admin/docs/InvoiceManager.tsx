"use client";

import { todayIST } from "@/lib/today";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useBusiness } from "@/components/admin/BusinessProvider";
import { Loader2, Pencil, Plus, Printer, Share2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DeleteRowButton } from "@/components/admin/dialogs/DeleteRowButton";
import { ClientName, EditDocClientButton, Field, SetupNotice, selectCls } from "@/components/admin/docs/shared";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { deleteDocument, getNextDocNo, saveInvoice, updateInvoice } from "@/lib/actions/documents";
import type { EstimateOption, GstInvoice } from "@/lib/doc-types";
import { printInvoiceDocument } from "@/lib/print/documents";
import { money } from "@/lib/print/frame";
import { formatDate } from "@/lib/format";
import { sharePdf } from "@/components/admin/docs/SharePdfButton";

const today = () => todayIST();

type BillType = "GST" | "Non-GST";
const TYPES: { id: BillType; name: string; tag: string }[] = [
  { id: "GST", name: "Tax Invoice", tag: "With GST" },
  { id: "Non-GST", name: "Bill of Supply", tag: "Without GST" },
];
const KIND = { GST: "invoice", "Non-GST": "invoice-nongst" } as const;

/** "Tax Invoice" or "Bill of Supply". */
export const invoiceKind = (inv: GstInvoice) => TYPES.find((t) => t.id === inv.invoice_type)?.name ?? inv.invoice_type;

export function printInvoice(inv: GstInvoice) {
  printInvoiceDocument(
    {
      no: inv.no,
      type: inv.invoice_type,
      siteName: inv.site_name,
      workType: inv.work_type,
      date: inv.doc_date,
      client: inv.client?.name ?? "",
      clientMobile: inv.client_mobile,
      clientAddress: inv.client_address,
      clientGstin: inv.client_gstin,
      subtotal: Number(inv.subtotal),
      discount: Number(inv.discount),
      transport: Number(inv.transport),
      hamali: Number(inv.hamali),
      taxable: Number(inv.taxable),
      gstRate: Number(inv.gst_rate),
      tax: Number(inv.tax),
      total: Number(inv.total),
      received: Number(inv.received),
    },
    inv.lines,
    { name: inv.client?.name ?? "", phone: inv.client?.phone, address: inv.client?.address, gstin: inv.client?.gstin }
  );
}

const balanceOf = (inv: GstInvoice) => Math.max(0, Math.round((Number(inv.total) - Number(inv.received || 0)) * 100) / 100);
const statusOf = (inv: GstInvoice) => (balanceOf(inv) <= 0 ? "Paid" : Number(inv.received) > 0 ? "Partly paid" : "Unpaid");
const STATUS_CLS: Record<string, string> = { Paid: "text-emerald-600", "Partly paid": "text-amber-600", Unpaid: "text-rose-600" };

const INVOICE_COLUMNS: Column<GstInvoice>[] = [
  { id: "date", header: "Date", value: (r) => r.doc_date, cell: (r) => formatDate(r.doc_date), filter: "date", className: "whitespace-nowrap text-[var(--text-muted)]" },
  { id: "no", header: "No.", value: (r) => r.no, filter: "text", className: "font-medium whitespace-nowrap" },
  { id: "client", header: "Client", value: (r) => r.client?.name ?? "", cell: (r) => <ClientName id={r.client_id} name={r.client?.name ?? ""} /> },
  { id: "type", header: "Type", value: (r) => invoiceKind(r), className: "text-[var(--text-muted)]" },
  { id: "site", header: "Site", value: (r) => r.site_name ?? "", cell: (r) => r.site_name || "-", className: "text-[var(--text-muted)]" },
  { id: "total", header: "Total", value: (r) => Number(r.total), cell: (r) => money(r.total), filter: "range", align: "right" },
  { id: "received", header: "Received", value: (r) => Number(r.received || 0), cell: (r) => money(r.received), filter: "range", align: "right" },
  { id: "balance", header: "Balance", value: (r) => balanceOf(r), cell: (r) => money(balanceOf(r)), filter: "range", align: "right", className: "font-medium" },
  { id: "status", header: "Status", value: (r) => statusOf(r), cell: (r) => <span className={STATUS_CLS[statusOf(r)]}>{statusOf(r)}</span> },
];

export function InvoiceManager({
  initialNo,
  estimates,
  rows,
  setup,
}: {
  initialNo: string;
  estimates: EstimateOption[];
  rows: GstInvoice[];
  setup: boolean;
}) {
  const [estimateId, setEstimateId] = useState("");
  const [no, setNo] = useState(initialNo);
  const [date, setDate] = useState(today());
  const business = useBusiness();
  const startType: BillType = business.gstin ? "GST" : "Non-GST";
  const [type, setType] = useState<BillType>(startType);
  const [gst, setGst] = useState(18);
  const [received, setReceived] = useState(0);
  const [pending, startTransition] = useTransition();
  const [noLoading, setNoLoading] = useState(false);
  const [editing, setEditing] = useState<GstInvoice | null>(null);
  // The create / edit form stays folded away until it's needed, so the page opens on the list.
  const [showForm, setShowForm] = useState(false);
  const [deleting, setDeleting] = useState<GstInvoice | null>(null);

  const est = editing
    ? ({ id: editing.estimate_id ?? "", no: editing.estimate_no ?? "", client: rows.find((r) => r.id === editing.id)?.client ?? editing.client, taxable: editing.taxable, subtotal: editing.subtotal, total: editing.total, site_name: editing.site_name } as unknown as EstimateOption)
    : estimates.find((e) => e.id === estimateId);

  function startEdit(inv: GstInvoice) {
    setEditing(inv);
    setType(inv.invoice_type === "GST" ? "GST" : "Non-GST");
    setNo(inv.no);
    setDate(inv.doc_date);
    setGst(Number(inv.gst_rate) || 18);
    setReceived(Number(inv.received) || 0);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function cancelEdit() {
    setEditing(null);
    setShowForm(false);
    setEstimateId("");
    setReceived(0);
    setDate(today());
    setNo(await getNextDocNo(KIND[type]));
  }
  const shownNo = no;
  const taxable = Number(est?.taxable ?? est?.subtotal ?? 0);
  const rate = type === "GST" ? gst : 0;
  const tax = (taxable * rate) / 100;
  const invoiceTotal = type === "GST" ? Math.round(taxable + tax) : Math.round(taxable * 100) / 100;

  // Each type has its own serial, so switching asks the server for that type's next number.
  async function changeType(next: BillType) {
    setType(next);
    setNoLoading(true);
    try {
      setNo(editing && editing.invoice_type === next ? editing.no : await getNextDocNo(KIND[next]));
    } finally {
      setNoLoading(false);
    }
  }

  // An estimate can be billed once - as GST or Non-GST, not both.
  const invoicedBy = new Map(rows.filter((r) => r.estimate_id).map((r) => [r.estimate_id!, r.no]));

  function save() {
    startTransition(async () => {
      const res = editing
        ? await updateInvoice(editing.id, { no, date, type, gstRate: gst, received })
        : await saveInvoice({ estimateId, no, date, type, gstRate: gst, received });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (editing) {
        toast.success("Invoice updated.");
        setEditing(null);
        setShowForm(false);
        setReceived(0);
        setDate(today());
        setNo(await getNextDocNo(KIND[type]));
        return;
      }
      toast.success(
        type === "GST"
          ? "Invoice saved. GST statutory reporting must be verified with your accountant."
          : "Bill of Supply saved."
      );
      setEstimateId("");
      setReceived(0);
      setShowForm(false);
      setNo(await getNextDocNo(KIND[type]));
    });
  }

  return (
    <div className="space-y-6">
      {setup && <SetupNotice />}

      {showForm && (
      <div className="rounded-xl border border-[var(--border)] bg-white p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-sm">{editing ? `Edit Invoice ${editing.no}` : "Create Invoice from Detail Sheet"}</h2>
          <Button type="button" variant="ghost" size="icon-sm" title="Close" onClick={cancelEdit}>
            <X className="size-4" />
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Field label="Detail Sheet">
            <select className={selectCls} value={editing ? "" : estimateId} disabled={!!editing} onChange={(e) => setEstimateId(e.target.value)}>
              <option value="">{editing ? `${editing.estimate_no ?? "Detail Sheet"} (billed)` : estimates.length ? "Select Detail Sheet" : "No Detail Sheets yet"}</option>
              {estimates.map((e) => {
                const billed = invoicedBy.get(e.id);
                return (
                  <option key={e.id} value={e.id} disabled={!!billed}>
                    {e.no} - {e.client?.name}
                    {e.site_name ? ` - ${e.site_name}` : ""} - {money(e.total)}
                    {billed ? ` (already billed: ${billed})` : ""}
                  </option>
                );
              })}
            </select>
          </Field>
          <Field label="Invoice Number">
            <div className="relative">
              <Input value={shownNo} disabled={noLoading} onChange={(e) => setNo(e.target.value)} />
              {noLoading && <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 size-4 animate-spin text-[var(--text-muted)]" />}
            </div>
          </Field>
          <Field label="Invoice Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {type === "GST" && (
            <Field label="GST %">
              <select className={selectCls} value={gst} onChange={(e) => setGst(Number(e.target.value))}>
                {[0, 5, 12, 18, 28].map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Advance (₹)">
            <Input type="number" min="0" step="0.01" placeholder="0" value={received || ""} onChange={(e) => setReceived(Number(e.target.value))} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-2 max-w-md" role="radiogroup" aria-label="Type of bill">
          {TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={type === t.id}
              disabled={t.id === "GST" && !business.gstin}
              onClick={() => changeType(t.id)}
              className={`rounded-lg border p-3 text-center transition-colors disabled:opacity-50 ${
                type === t.id ? "border-[var(--brand-2)] bg-[var(--brand-2)]/5 ring-1 ring-[var(--brand-2)]" : "border-[var(--border)] hover:bg-[var(--bg-2)]"
              }`}
            >
              <span className="block text-sm font-medium leading-tight">{t.name}</span>
              <span className="block text-xs text-[var(--text-muted)]">{t.tag}</span>
            </button>
          ))}
        </div>
        {!business.gstin && (
          <p className="text-xs text-[var(--text-muted)]">
            To make GST invoices, first add your GSTIN in <Link href="/admin/settings" className="text-[var(--brand-2)] hover:underline">Settings</Link>.
          </p>
        )}

        <p className="rounded-md border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-sm">
          {est ? (
            <>
              {est.client && <span className="float-right ml-2"><EditDocClientButton client={est.client} /></span>}
              Client: <b>{est.client?.name}</b> · GSTIN: {est.client?.gstin || "Not entered"} · Detail Sheet: {est.no}
              <br />
              Taxable value: {money(taxable)} · GST {rate}%: {money(tax)} ·{" "}
              <b>{type === "GST" ? "Invoice total" : "Bill total (no GST)"}: {money(invoiceTotal)}</b>
            </>
          ) : (
            "The bill amount will appear after you select a Detail Sheet. Only Detail Sheets can be billed - convert an Estimate to a Detail Sheet first."
          )}
        </p>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={pending}>
            {pending && <Loader2 className="size-4 animate-spin" />} {editing ? "Update Invoice" : "Save Invoice"}
          </Button>
          <Button type="button" variant="outline" onClick={cancelEdit} disabled={pending}>
            Cancel
          </Button>
        </div>
      </div>
      )}

      <DataTable
        title="Saved Invoices"
        rows={rows}
        columns={INVOICE_COLUMNS}
        rowKey={(inv) => inv.id}
        empty="No saved invoices yet."
        searchPlaceholder="Search invoices…"
        toolbar={
          !showForm && (
            <Button type="button" size="sm" onClick={() => { setEditing(null); setShowForm(true); }}>
              <Plus className="size-4" /> New Invoice
            </Button>
          )
        }
        actions={(inv) => [
          { label: "View / Print", icon: Printer, onSelect: () => printInvoice(inv) },
          { label: "Share PDF", icon: Share2, onSelect: () => void sharePdf(() => printInvoice(inv), `${inv.client?.name ?? ""} ${inv.no}`) },
          { label: "Edit", icon: Pencil, onSelect: () => startEdit(inv) },
          { label: "Delete", icon: Trash2, destructive: true, onSelect: () => setDeleting(inv) },
        ]}
        footer={(shown) => (
          <tr className="border-t bg-[var(--bg-2)] font-semibold">
            <td className="p-2" colSpan={5}>Total ({shown.length})</td>
            <td className="p-2 text-right">{money(shown.reduce((s, r) => s + Number(r.total || 0), 0))}</td>
            <td className="p-2 text-right">{money(shown.reduce((s, r) => s + Number(r.received || 0), 0))}</td>
            <td className="p-2 text-right">{money(shown.reduce((s, r) => s + balanceOf(r), 0))}</td>
            <td colSpan={2} />
          </tr>
        )}
      />
      {deleting && (
        <DeleteRowButton
          open
          onOpenChange={(o) => !o && setDeleting(null)}
          what="invoice"
          action={async () => {
            const r = await deleteDocument("invoice", deleting.id);
            if (!r.ok) throw new Error(r.error);
          }}
        />
      )}
    </div>
  );
}
