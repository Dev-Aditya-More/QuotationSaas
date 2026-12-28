import Link from "next/link";
import { requestPasswordReset } from "@/lib/actions/auth";
import { AuthCard, AuthField } from "@/components/auth/AuthCard";

export default function ForgotPasswordPage() {
  return (
    <AuthCard
      title="Forgot password"
      hint="We'll email you a link to set a new one."
      action={requestPasswordReset}
      submit="Send link"
      busy="Sending…"
      footer={<Link href="/admin/login" className="hover:underline">Back to sign in</Link>}
    >
      <AuthField label="Email" name="email" type="email" autoComplete="username" />
    </AuthCard>
  );
}
