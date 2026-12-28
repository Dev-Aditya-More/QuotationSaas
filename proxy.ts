import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { PIN_COOKIE, verifyPinToken } from "@/lib/pin-lock";
import { getSessionContext } from "@/lib/session-context";

/** Pages for people who are not signed in; a signed-in user is sent on to the dashboard. */
const GUEST = ["/admin/login", "/admin/register", "/admin/forgot-password"];

/**
 * Guards every /admin page: signed in -> has a business -> PIN unlocked. This decides which PAGE opens;
 * which DATA a user can reach is enforced separately by the database's row rules.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { pathname, search } = request.nextUrl;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  /** Redirect that keeps a session refreshed during this request. */
  const go = (path: string, query = "") => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = query;
    const r = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };

  // The email link signs the user in by itself.
  if (pathname === "/admin/auth/confirm") return response;

  // getClaims verifies the session JWT (and refreshes it when expired).
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;

  if (!userId) return GUEST.includes(pathname) ? response : go("/admin/login");
  if (GUEST.includes(pathname)) return go("/admin");

  // POSTs are Server Actions from a page that is already open; redirecting those would break them mid-way.
  if (request.method !== "GET" || pathname === "/admin/reset-password") return response;

  let ctx;
  try {
    ctx = await getSessionContext(supabase);
  } catch (e) {
    console.error(e);
    return new NextResponse("We can't reach the database right now. Please try again in a minute.", { status: 503 });
  }

  if (!ctx) return pathname === "/admin/setup" ? response : go("/admin/setup");
  if (pathname === "/admin/setup") return go("/admin");

  // Second gate: a PIN, so a browser that remembers the login can't be opened by whoever picks up the device.
  if (ctx.pin_version && pathname !== "/admin/unlock") {
    const secret = process.env.APP_PIN_SECRET;
    const subject = { userId, businessId: ctx.business_id, pinVersion: ctx.pin_version };
    const unlocked = !!secret && (await verifyPinToken(secret, subject, request.cookies.get(PIN_COOKIE)?.value));
    if (!unlocked) return go("/admin/unlock", `?next=${encodeURIComponent(pathname + search)}`);
  }

  return response;
}

export const config = {
  matcher: ["/admin/:path*"],
};
