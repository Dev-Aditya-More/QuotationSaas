import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/session-context";

/** Landing point of the links in verification and password emails. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const next = safeNext(q.get("next"));
  const supabase = await createClient();

  let ok = false;
  const tokenHash = q.get("token_hash");
  const code = q.get("code");
  if (tokenHash) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type: (q.get("type") ?? "email") as EmailOtpType })).error;
  } else if (code) {
    // Works only in the browser that asked for the email.
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }
  redirect(ok ? next : "/admin/login?link=failed");
}
