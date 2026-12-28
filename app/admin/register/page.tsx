import Link from "next/link";
import { register } from "@/lib/actions/auth";
import { AuthCard, AuthField, NewPasswordFields } from "@/components/auth/AuthCard";

export default function RegisterPage() {
  return (
    <AuthCard
      title="Create your account"
      hint="Next you'll add your business. It takes about a minute."
      action={register}
      submit="Create account"
      busy="Creating…"
      footer={<Link href="/admin/login" className="hover:underline">Already have an account? Sign in</Link>}
    >
      <AuthField label="Email" name="email" type="email" autoComplete="username" />
      <NewPasswordFields />
    </AuthCard>
  );
}
