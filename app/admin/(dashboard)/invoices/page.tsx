import { InvoiceManager } from "@/components/admin/docs/InvoiceManager";
import { getBusiness } from "@/lib/actions/business";
import { getNextDocNo, listEstimateOptions, listInvoices } from "@/lib/actions/documents";

export default async function InvoicesPage() {
  const business = await getBusiness();
  const [nextNo, estimates, { rows, setup }] = await Promise.all([
    getNextDocNo(business.gstin ? "invoice" : "invoice-nongst"),
    listEstimateOptions(),
    listInvoices(),
  ]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">GST &amp; Invoices</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Create a bill from a Detail Sheet. This software does not file GST returns.
        </p>
      </div>
      <InvoiceManager initialNo={nextNo} estimates={estimates} rows={rows} setup={setup} />
    </div>
  );
}
