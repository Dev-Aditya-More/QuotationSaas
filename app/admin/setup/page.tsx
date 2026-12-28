import { logout, setupBusiness } from "@/lib/actions/auth";
import { AuthCard, AuthField } from "@/components/auth/AuthCard";
import { Label } from "@/components/ui/label";

const TRADES = [
  ["glass", "Glass & aluminium work"],
  ["interior", "Interior work"],
  ["civil", "Civil work"],
  ["general", "Something else"],
];

export default function SetupPage() {
  return (
    <AuthCard
      title="Your business"
      hint="You can change all of this later in Settings."
      action={setupBusiness}
      submit="Open my dashboard"
      busy="Setting up…"
      footer={<form action={logout}><button type="submit" className="hover:underline">Sign out</button></form>}
    >
      <AuthField label="Business name" name="name" maxLength={120} autoComplete="organization" />
      <AuthField label="Phone (optional)" name="phone" type="tel" required={false} autoComplete="tel" />
      <div className="space-y-1.5">
        <Label htmlFor="trade">What do you do?</Label>
        <select id="trade" name="trade" required defaultValue="" className="w-full h-10 rounded-md border border-input bg-white px-3 text-sm">
          <option value="" disabled>Choose one</option>
          {TRADES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
    </AuthCard>
  );
}
