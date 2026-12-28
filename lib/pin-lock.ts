/**
 * The "this browser is unlocked" cookie. The PIN itself is stored and checked only inside the database
 * (see supabase/migrations/0002_functions.sql). Web Crypto only, so it also runs in proxy.ts.
 */
export const PIN_COOKIE = "app_pin_ok";

/** How long an unlock lasts even if the browser tab is left open. */
export const PIN_SESSION_MS = 6 * 60 * 60 * 1000; // 6 hours

/** Ties an unlock to one user, one business and the current PIN: a different login or a changed PIN locks again. */
export type PinSubject = { userId: string; businessId: string; pinVersion: string };

/** The signing secret, or null when missing or short enough to guess (a guessed one would let someone skip the PIN). */
export function pinSecret(): string | null {
  const secret = process.env.APP_PIN_SECRET?.trim() ?? "";
  return secret.length >= 32 ? secret : null;
}

const enc = new TextEncoder();
const message = (s: PinSubject, expiresAt: number) => enc.encode(`${s.userId}|${s.businessId}|${s.pinVersion}|${expiresAt}`);
const key = (secret: string) =>
  crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function signPinToken(secret: string, subject: PinSubject, expiresAt: number): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), message(subject, expiresAt)));
  return `${expiresAt}.${Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function verifyPinToken(secret: string, subject: PinSubject, token: string | undefined): Promise<boolean> {
  const m = token?.match(/^(\d{1,15})\.([0-9a-f]{64})$/);
  if (!m || Date.now() > Number(m[1])) return false;
  const sig = Uint8Array.from(m[2].match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.verify("HMAC", await key(secret), sig, message(subject, Number(m[1])));
}
