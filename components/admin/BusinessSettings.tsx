"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { saveBusiness } from "@/lib/actions/business";
import { defaultQuoteTerms, type Business } from "@/lib/business";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Fits any picture into the 480 x 267 box the print layouts are built around. */
async function readLogo(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = 480;
  c.height = 267;
  const k = Math.min(c.width / bmp.width, c.height / bmp.height);
  const w = bmp.width * k, h = bmp.height * k;
  const g = c.getContext("2d")!;
  g.drawImage(bmp, (c.width - w) / 2, (c.height - h) / 2, w, h);
  const png = c.toDataURL("image/png");
  if (png.length <= 200000) return png;
  // Photos make a heavy PNG: use a JPEG on white instead.
  g.globalCompositeOperation = "destination-over";
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

export function BusinessSettings({ business: b }: { business: Business }) {
  const [state, action, pending] = useActionState(saveBusiness, { error: null });
  // Controlled, because React clears uncontrolled fields after every submit, also a failed one.
  const [v, setV] = useState({ ...b, quote_terms: defaultQuoteTerms(b) });
  useEffect(() => {
    if (state.saved) toast.success("Business profile saved");
  }, [state.saved]);

  type TextKey = Exclude<keyof Business, "id" | "uses_labour" | "uses_measurements">;
  const field = (name: TextKey, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`b-${name}`}>{label}</Label>
      <Input id={`b-${name}`} name={name} value={v[name] ?? ""} onChange={(e) => setV({ ...v, [name]: e.target.value })} {...props} />
    </div>
  );
  const check = (name: "uses_labour" | "uses_measurements", label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} checked={v[name]} onChange={(e) => setV({ ...v, [name]: e.target.checked })} /> {label}
    </label>
  );

  return (
    <form action={action} className="rounded-xl border border-[var(--border)] bg-white p-4 space-y-5 lg:col-span-2">
      <div>
        <p className="font-semibold text-sm">Business Profile</p>
        <p className="text-xs text-[var(--text-muted)]">Printed on your quotations, estimates and bills. Anything left empty is simply not printed.</p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        {v.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={v.logo} alt="Your logo" className="h-20 w-36 rounded border border-[var(--border)] object-contain" />
        ) : (
          <div className="h-20 w-36 rounded border border-dashed border-[var(--border)] grid place-items-center text-xs text-[var(--text-muted)]">No logo</div>
        )}
        <input type="hidden" name="logo" value={v.logo ?? ""} />
        <div className="space-y-1.5">
          <Label htmlFor="logo-file">Logo</Label>
          <Input
            id="logo-file"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="max-w-xs"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const logo = await readLogo(file);
                setV((old) => ({ ...old, logo }));
              } catch {
                toast.error("Couldn't read that picture. Try a PNG or JPG.");
              }
            }}
          />
          {v.logo && <button type="button" className="text-xs text-destructive hover:underline" onClick={() => setV({ ...v, logo: null })}>Remove logo</button>}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {field("name", "Business name", { required: true, maxLength: 120 })}
        {field("phone", "Phone", { type: "tel" })}
        {field("email", "Email", { type: "email" })}
        <div className="sm:col-span-2">{field("address", "Address")}</div>
        {field("gstin", "GSTIN (leave empty if not registered)", { maxLength: 15, className: "uppercase" })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 border-t border-[var(--border)] pt-4">
        <p className="sm:col-span-2 lg:col-span-3 text-xs text-[var(--text-muted)]">Where clients pay you. Check these twice: they are printed on every bill and used for the scan-to-pay code.</p>
        {field("upi_id", "UPI ID", { placeholder: "name@bank" })}
        {field("bank_account_name", "Account name")}
        {field("bank_name", "Bank and branch")}
        {field("bank_account_no", "Account number", { inputMode: "numeric" })}
        {field("bank_ifsc", "IFSC", { maxLength: 11, className: "uppercase" })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[var(--border)] pt-4">
        {field("invoice_prefix", "GST invoice numbers start with", { maxLength: 4, required: true, className: "uppercase" })}
        {field("bill_prefix", "Non-GST bill numbers start with", { maxLength: 4, required: true, className: "uppercase" })}
        <div className="sm:col-span-2 space-y-1.5">
          <Label htmlFor="b-quote_terms">Terms on new quotations (one per line)</Label>
          <Textarea id="b-quote_terms" name="quote_terms" rows={7} value={v.quote_terms} onChange={(e) => setV({ ...v, quote_terms: e.target.value })} />
        </div>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--border)] pt-4">
        <label className="flex items-center gap-2 text-sm">
          What you do
          <select name="trade" value={v.trade} onChange={(e) => setV({ ...v, trade: e.target.value as Business["trade"] })} className="h-9 rounded-md border border-input bg-white px-2 text-sm">
            <option value="glass">Glass &amp; aluminium</option>
            <option value="interior">Interior</option>
            <option value="civil">Civil</option>
            <option value="general">Something else</option>
          </select>
        </label>
        {check("uses_labour", "Track labour")}
        {check("uses_measurements", "Use the Measurement Book")}
      </div>

      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save profile"}</Button>
    </form>
  );
}
