import Link from "next/link";
import { login } from "@/lib/actions/auth";
import { AuthCard, AuthField } from "@/components/auth/AuthCard";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  const { link } = await searchParams;
  return (
    <AuthCard
      title="Sign in"
      action={login}
      submit="Sign in"
      busy="Signing in…"
      notice={link === "failed" ? "That link was already used, has expired, or was opened in another browser. Try signing in; if that fails, use “Forgot password?”." : undefined}
      footer={
        <>
          <Link href="/admin/register" className="hover:underline">Create an account</Link>
          <Link href="/admin/forgot-password" className="hover:underline">Forgot password?</Link>
        </>
      }
    >
      <AuthField label="Email" name="email" type="email" autoComplete="username" />
      <AuthField label="Password" name="password" type="password" autoComplete="current-password" />
    </AuthCard>
  );
}
