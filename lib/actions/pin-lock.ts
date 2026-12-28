"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PIN_COOKIE, PIN_SESSION_MS, signPinToken } from "@/lib/pin-lock";
import { getSessionContext, safeNext } from "@/lib/session-context";

type PinResult = { ok: boolean; wait_seconds?: number };
type FormState = { error: string | null; success?: boolean };

const wrongPin = (r: PinResult, what: string) =>
  r.wait_seconds ? `Too many wrong tries. Wait ${Math.ceil(r.wait_seconds / 60)} minutes and try again.` : `${what} is incorrect.`;

async function forgetUnlock() {
  (await cookies()).delete({ name: PIN_COOKIE, path: "/admin" });
}

export async function getPinLockStatus(): Promise<{ enabled: boolean; secretConfigured: boolean }> {
  const ctx = await getSessionContext(await createClient());
  return { enabled: !!ctx?.pin_version, secretConfigured: !!process.env.APP_PIN_SECRET };
}

/** Sets or changes the PIN (owner only; changing needs the current one). This browser locks again straight away. */
export async function setPin(_prev: FormState, formData: FormData): Promise<FormState> {
  const newPin = String(formData.get("new_pin") ?? "").trim();
  const currentPin = String(formData.get("current_pin") ?? "").trim();
  if (!/^\d{4,8}$/.test(newPin)) return { error: "PIN must be 4–8 digits." };
  if (newPin !== String(formData.get("confirm_pin") ?? "").trim()) return { error: "PINs don't match." };
  // Without the secret nobody could unlock afterwards.
  if (!process.env.APP_PIN_SECRET) return { error: "PIN lock isn't available yet: APP_PIN_SECRET is not set on the server." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_pin", { p_new: newPin, p_current: currentPin || null });
  if (error) return { error: /Only the owner/.test(error.message) ? error.message : "Couldn't save the PIN. Try again." };
  if (!(data as PinResult).ok) return { error: wrongPin(data as PinResult, "Current PIN") };
  await forgetUnlock();
  return { error: null, success: true };
}

export async function removePin(currentPin: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_pin", { p_current: currentPin.trim() || null });
  if (error) return { error: /Only the owner/.test(error.message) ? error.message : "Couldn't turn the PIN off. Try again." };
  if (!(data as PinResult).ok) return { error: wrongPin(data as PinResult, "Current PIN") };
  await forgetUnlock();
  return { error: null, success: true };
}

export async function verifyPinAndUnlock(_prev: FormState, formData: FormData): Promise<FormState> {
  const next = safeNext(String(formData.get("next") ?? ""));
  const supabase = await createClient();
  const [{ data: auth }, ctx] = await Promise.all([supabase.auth.getClaims(), getSessionContext(supabase)]);
  const userId = auth?.claims?.sub;
  if (!userId || !ctx) redirect("/admin");

  if (ctx.pin_version) {
    const secret = process.env.APP_PIN_SECRET;
    if (!secret) return { error: "PIN lock isn't fully set up: APP_PIN_SECRET is missing on the server." };
    const { data, error } = await supabase.rpc("verify_pin", { p_pin: String(formData.get("pin") ?? "").trim() });
    if (error) return { error: "Couldn't check the PIN. Try again." };
    if (!(data as PinResult).ok) return { error: wrongPin(data as PinResult, "PIN") };

    const subject = { userId, businessId: ctx.business_id, pinVersion: ctx.pin_version };
    (await cookies()).set(PIN_COOKIE, await signPinToken(secret, subject, Date.now() + PIN_SESSION_MS), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/admin",
      // No maxAge on purpose: the browser drops it when closed; the 6-hour cap is inside the token.
    });
  }
  redirect(next);
}

/** Forgotten PIN: the database clears it only for an owner who typed the account password in the last 10 minutes. */
export async function forgotPin(): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("forgot_pin");
  if (error) return { error: "Something went wrong. Try again." };
  if (!data) return { error: "To remove the PIN, the owner must sign out, sign in again with the password, and press this within 10 minutes." };
  await forgetUnlock();
  redirect("/admin/settings");
}
