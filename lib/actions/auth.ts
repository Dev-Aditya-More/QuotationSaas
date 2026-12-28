"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PIN_COOKIE } from "@/lib/pin-lock";

export type AuthState = { error: string | null; message?: string };

const MIN_PASSWORD = 8;
const TRADES = ["glass", "interior", "civil", "general"];
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Links in emails always use the configured address, never the one from the request. */
const emailLink = (next: string) =>
  `${(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "")}/admin/auth/confirm?next=${encodeURIComponent(next)}`;

function newPassword(formData: FormData): { password: string } | { error: string } {
  const password = String(formData.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { error: `Use a password of at least ${MIN_PASSWORD} characters.` };
  if (password !== String(formData.get("confirm") ?? "")) return { error: "The two passwords don't match." };
  return { password };
}

export async function login(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = text(formData, "email");
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter both email and password." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error?.code === "email_not_confirmed") return { error: "Please open the link in the email we sent you first." };
  if (error?.status === 429) return { error: "Too many tries. Please wait a few minutes." };
  if (error) return { error: "Incorrect email or password." };
  redirect("/admin");
}

export async function register(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = text(formData, "email");
  if (!email) return { error: "Enter your email address." };
  const pw = newPassword(formData);
  if ("error" in pw) return pw;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: pw.password,
    options: { emailRedirectTo: emailLink("/admin/setup") },
  });
  if (error?.code === "weak_password") return { error: "That password is too easy to guess. Try a longer one." };
  if (error?.status === 429) return { error: "Too many tries. Please wait a few minutes." };
  if (error) return { error: "Couldn't create the account. Check the email address and try again." };
  if (data.session) redirect("/admin/setup");
  // Same answer whether or not the address already has an account, so nobody can probe for customers.
  return { error: null, message: `We sent a link to ${email}. Open it to finish. Already registered? Sign in instead.` };
}

export async function requestPasswordReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = text(formData, "email");
  if (!email) return { error: "Enter your email address." };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: emailLink("/admin/reset-password") });
  if (error?.status === 429) return { error: "Too many tries. Please wait a few minutes." };
  return { error: null, message: `If ${email} has an account, a link to set a new password is on its way.` };
}

export async function updatePassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const pw = newPassword(formData);
  if ("error" in pw) return pw;
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: pw.password });
  if (error?.code === "same_password") return { error: "Choose a password different from the old one." };
  if (error) return { error: "Couldn't change the password. Ask for a new link and try again." };
  redirect("/admin");
}

export async function setupBusiness(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const name = text(formData, "name");
  const phone = text(formData, "phone");
  const trade = text(formData, "trade");
  if (!name || name.length > 120) return { error: "Enter your business name." };
  if (phone && phone.replace(/\D/g, "").length < 10) return { error: "Enter a 10-digit phone number, or leave it empty." };
  if (!TRADES.includes(trade)) return { error: "Choose what your business does." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_business", { p_name: name, p_phone: phone, p_trade: trade });
  // A double click: the first request already made the business.
  if (error && !/already has a business/.test(error.message)) return { error: "Couldn't set up the business. Please try again." };
  redirect("/admin");
}

export async function logout() {
  const supabase = await createClient();
  // This device only; signing out on the phone should not close the office computer.
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete({ name: PIN_COOKIE, path: "/admin" });
  redirect("/admin/login");
}
