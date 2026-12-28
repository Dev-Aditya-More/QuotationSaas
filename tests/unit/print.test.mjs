import "./alias.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.window = globalThis; // the templates only run in a browser
const { setPrintBusiness, invoiceNumber, stateOf, upiPayee, defaultQuoteTerms } = await import("../../lib/business.ts");
const { DEFAULT_PRINT_THEME, setPrintTheme } = await import("../../lib/print/theme.ts");
const { captureDocument } = await import("../../lib/print/frame.ts");
const docs = await import("../../lib/print/documents.ts");

const LOGO = "data:image/png;base64,iVBORw0KGgoAAAA=";
const full = {
  id: "1", name: "Patel & Sons <Glass>", trade: "glass", phone: "9811111111", email: "patel@test.in", address: "12 Ring Road, Surat",
  gstin: "24ABCDE1234F1Z5", logo: LOGO, bank_account_name: "Patel Sons", bank_name: "SBI, Surat", bank_account_no: "123456789012",
  bank_ifsc: "SBIN0001234", upi_id: "patel@sbi", invoice_prefix: "INV", bill_prefix: "BOS", quote_terms: null, uses_labour: true, uses_measurements: true,
};
const bare = {
  ...full, id: "2", name: "New Shop", trade: "general", phone: null, email: null, address: null, gstin: null, logo: null,
  bank_account_name: null, bank_name: null, bank_account_no: null, bank_ifsc: null, upi_id: null,
};
const line = { productType: "Window", hsn: "7610", qty: 1, unit: "Sq.Ft.", rate: 100, amount: 1000, sqft: 10, width: 24, height: 60, widthUnit: "in", heightUnit: "in" };
const doc = (workType, type) => ({ no: "X/001", date: "2026-12-01", client: "Asha", workType, type, subtotal: 1000, taxable: 1000, gstRate: 18, tax: 180, total: 1180, received: 0 });
const party = { name: "Asha" };

/** Every kind of document in every layout, as HTML. */
function printAll(business) {
  setPrintBusiness(business);
  const out = {};
  for (const layout of ["simple", "classic", "divine"]) {
    setPrintTheme({ ...DEFAULT_PRINT_THEME, invoiceLayout: layout });
    for (const work of ["Glass & Aluminium", "Civil"]) {
      const runs = {
        quotation: () => docs.printQuotationOrEstimate("quotation", doc(work), [{ name: "Window", unit: "Sq.Ft.", rate: 100 }], party),
        estimate: () => docs.printQuotationOrEstimate("estimate", doc(work), [line], party),
        detail: () => docs.printDetailSheet(doc(work), [line]),
        gst: () => docs.printInvoiceDocument(doc(work, "GST"), [line], party),
        bill: () => docs.printInvoiceDocument(doc(work, "Non-GST"), [line], party),
        ledger: () => docs.printLedger(party, [{ date: "2026-12-01", particulars: "Work", debit: 100, credit: 0 }]),
        measurements: () => docs.printMeasurementSheet(party, [{ id: "m", client_id: "c", site_name: "Home", measurement_date: "2026-12-01", items: [] }]),
      };
      for (const [k, run] of Object.entries(runs)) out[`${layout}/${work}/${k}`] = captureDocument(run).html;
    }
  }
  return out;
}

test("documents carry the business's own details, with its name escaped", () => {
  const all = printAll(full);
  assert.equal(Object.keys(all).length, 42);
  for (const [k, html] of Object.entries(all)) {
    assert.ok(html.includes(LOGO), `${k}: logo`);
    assert.ok(!html.includes("<Glass>"), `${k}: name not escaped`);
    if (k.endsWith("/gst") || k.endsWith("/bill")) {
      assert.ok(html.includes("123456789012") && html.includes("SBIN0001234"), `${k}: bank`);
      assert.ok(html.includes("data:image/gif;base64,"), `${k}: QR`);
    }
    if (k.endsWith("/gst")) assert.ok(html.includes("24ABCDE1234F1Z5"), `${k}: GSTIN`);
  }
});

test("a business with an empty profile prints its name and no one else's details, blanks or QR", () => {
  for (const [k, html] of Object.entries(printAll(bare))) {
    assert.ok(html.includes("New Shop"), `${k}: name`);
    assert.doesNotMatch(html, /Patel|123456789012|patel@sbi|Bank Details|Account No|Pay To|Scan to pay|data:image|undefined|null|NaN|Phone: |Email: |State: |GSTIN: <\/b>/, k);
  }
});

test("no document mentions the original business or loads anything from another server", () => {
  for (const b of [full, bare]) for (const [k, html] of Object.entries(printAll(b))) {
    assert.doesNotMatch(html, /ashwin|arnav|thokal|sambhajinagar|maharashtra|27AEGPT/i, k);
    assert.doesNotMatch(html, /(src|href)=["']?https?:|url\(["']?https?:/i, k);
  }
});

test("custom payment terms print exactly as typed", () => {
  setPrintBusiness(full);
  const print = (terms) => captureDocument(() => docs.printQuotationOrEstimate("quotation", { ...doc("Civil"), terms }, [{ name: "W", unit: "Nos", rate: 1 }], party)).html;
  assert.ok(print("Payment: 100% advance").includes("Payment: 100% advance"));
  assert.ok(!print("Payment: 100% advance").includes("50% advance"));
  setPrintBusiness({ ...full, quote_terms: "House rule one" });
  assert.ok(print(null).includes("House rule one"));
  assert.ok(!defaultQuoteTerms(bare).includes("Scaffolding"));
});

test("invoice numbers get the business's own prefix, once", () => {
  assert.equal(invoiceNumber("2026/27-001", "GST", full), "INV/2026/27-001");
  assert.equal(invoiceNumber("INV/2026/27-001", "GST", full), "INV/2026/27-001");
  assert.equal(invoiceNumber("inv/2026/27-001", "Non-GST", full), "BOS/2026/27-001");
  assert.equal(invoiceNumber("  ", "GST", full), "");
});

test("state and payee come from the profile", () => {
  assert.equal(stateOf("24ABCDE1234F1Z5"), "24-Gujarat");
  assert.equal(stateOf(null), "");
  assert.deepEqual(upiPayee(full), { pa: "patel@sbi", pn: "Patel Sons" });
  assert.equal(upiPayee({ ...full, upi_id: null }).pa, "123456789012@SBIN0001234.ifsc.npci.upi");
  assert.equal(upiPayee({ ...full, upi_id: null, bank_ifsc: null }), null);
});
