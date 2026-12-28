"use client";

import { useActionState } from "react";
import type { AuthState } from "@/lib/actions/auth";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Shared frame of the sign-in, register, password and setup pages. */
export function AuthCard({
  title,
  hint,
  notice,
  action,
  submit,
  busy,
  children,
  footer,
}: {
  title: string;
  hint?: string;
  notice?: string;
  action: (prev: AuthState, formData: FormData) => Promise<AuthState>;
  submit: string;
  busy: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm bg-white border border-[var(--border)] rounded-2xl shadow-sm p-6 sm:p-8">
        <Logo />
        <h1 className="mt-6 text-xl font-semibold">{title}</h1>
        {hint && <p className="mt-1 text-sm text-[var(--text-muted)]">{hint}</p>}
        {state.message ? (
          <p role="status" className="mt-6 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{state.message}</p>
        ) : (
          <form action={formAction} className="mt-6 space-y-4">
            {notice && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>}
            {children}
            {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
            <Button type="submit" disabled={pending} className="w-full h-10">{pending ? busy : submit}</Button>
          </form>
        )}
        {footer && <div className="mt-6 flex flex-wrap justify-between gap-2 text-sm text-[var(--brand-2)]">{footer}</div>}
      </div>
    </main>
  );
}

export function AuthField({ label, name, ...props }: { label: string; name: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} required className="h-10" {...props} />
    </div>
  );
}

export function NewPasswordFields() {
  return (
    <>
      <AuthField label="Password (at least 8 characters)" name="password" type="password" minLength={8} autoComplete="new-password" />
      <AuthField label="Type the password again" name="confirm" type="password" minLength={8} autoComplete="new-password" />
    </>
  );
}
