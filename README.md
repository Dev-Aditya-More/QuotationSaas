# Quotation Desk (working title)

Quotations, bills and ledgers for small businesses. Each business that registers gets its own isolated workspace.
Next.js 16 + Supabase. Built from the admin panel of the `glass-business` project, which stays separate.

## Set up

1. Create a **new** Supabase project (never use the Ashwin one).
2. In its SQL Editor, run the files in `supabase/migrations` in order: `0001`, `0002`, `0003`.
3. Authentication > URL Configuration: set the Site URL to `http://localhost:3000` and add the redirect URL
   `http://localhost:3000/admin/auth/confirm**`. Add the live address too when there is one.
4. Authentication > Sign In / Providers > Email: keep "Confirm email" on.
5. Copy `.env.example` to `.env.local` and fill it in. Then `npm install` and `npm run dev`.

Before real customers: connect your own SMTP sender (Supabase's built-in one is only for testing). To let email links
open in any browser, point the "Confirm signup" and "Reset password" templates at
`{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email` (use `type=recovery` for the password one).

## How businesses are kept apart

- Every business table has `business_id`. The database fills it from the login; the app never sends it.
- Row level security checks it on every read and write, so a forgotten filter in the app can't leak data.
- Foreign keys and unique rules include `business_id`, so rows can't link to or collide with another business's.
- Registration, PIN, reset and AI limits are database functions that check the caller themselves.

A new business table needs all of that too; `npm test` fails if one doesn't have it.
On the server, never keep business data in a module-level variable: it would be shared between businesses.

## Checks

`npm test` (runs the real migrations on an in-process Postgres), `npm run typecheck`, `npm run lint`, `npm run build`.
