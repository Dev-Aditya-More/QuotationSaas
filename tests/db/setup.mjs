// Runs the real migrations on an in-process Postgres (PGlite) that imitates Supabase's roles and auth helpers.
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const DIR = new URL("../../supabase/migrations/", import.meta.url);

export const BUSINESS_TABLES = [
  "financial_years", "clients", "labourers", "vendors", "projects", "client_work", "client_payments",
  "labour_work", "labour_payments", "vendor_bills", "vendor_payments", "quotations", "estimates",
  "gst_invoices", "item_catalog", "measurements", "measurement_items", "measurement_estimate_links",
];

export async function freshDb() {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema extensions;
    grant usage on schema auth, extensions, public to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    -- Supabase grants everything on new public objects by default; the migrations must close that themselves.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
  `);
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(new URL(f, DIR), "utf8"));
  }
  return db;
}

/** Runs one statement the way the API would: as `role`, with the user's JWT. */
export async function as(db, user, sql, params = []) {
  return db.transaction(async (tx) => {
    const claims = user ? { sub: user.id, email: user.email, role: "authenticated", ...(user.claims ?? {}) } : { role: "anon" };
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    return tx.query(sql, params);
  });
}

export async function addUser(db, email) {
  const { rows } = await db.query("insert into auth.users (email) values ($1) returning id", [email]);
  return { id: rows[0].id, email };
}

export async function addOwner(db, email, trade = "glass") {
  const user = await addUser(db, email);
  const { rows } = await as(db, user, "select public.create_business($1, '9000000000', $2) as id", [`${email} Ltd`, trade]);
  return { ...user, businessId: rows[0].id };
}

/** One row in every business table, inserted without ever mentioning business_id. Returns the ids by table. */
export async function seedAll(db, user) {
  const ids = {};
  const ins = async (table, row) => {
    const cols = Object.keys(row);
    const { rows } = await as(db, user,
      `insert into public.${table} (${cols.join(",")}) values (${cols.map((_, i) => `$${i + 1}`).join(",")}) returning id`,
      Object.values(row));
    ids[table] = rows[0].id;
  };
  const fy = await as(db, user, "select id from public.financial_years limit 1");
  ids.financial_years = fy.rows[0].id;
  const financial_year_id = ids.financial_years;
  await ins("clients", { name: "Client" });
  await ins("labourers", { name: "Worker" });
  await ins("vendors", { name: "Vendor" });
  const client_id = ids.clients, labourer_id = ids.labourers, vendor_id = ids.vendors;
  await ins("projects", { name: "Site", client_id, financial_year_id });
  const project_id = ids.projects;
  await ins("client_work", { client_id, project_id, financial_year_id, description: "work", amount: 1000 });
  await ins("quotations", { no: "2026/27-001", client_id, financial_year_id });
  await ins("estimates", { no: "2026-27/001", client_id, financial_year_id, source_quote_id: ids.quotations, client_work_id: ids.client_work, confirmed_at: new Date() });
  const estimate_id = ids.estimates;
  await ins("gst_invoices", { no: "INV/2026/27-001", client_id, estimate_id, financial_year_id });
  await ins("client_payments", { client_id, project_id, financial_year_id, client_work_id: ids.client_work, estimate_id, amount: 400, discount_amount: 100 });
  await ins("labour_work", { labourer_id, project_id, financial_year_id, estimate_id, description: "fit", amount: 300 });
  await ins("labour_payments", { labourer_id, financial_year_id, amount: 100 });
  await ins("vendor_bills", { vendor_id, project_id, financial_year_id, description: "glass", amount: 500 });
  await ins("vendor_payments", { vendor_id, financial_year_id, vendor_bill_id: ids.vendor_bills, amount: 200 });
  await ins("item_catalog", { category: "product", value: "Special item" });
  await ins("measurements", { client_id });
  await ins("measurement_items", { measurement_id: ids.measurements, serial_number: 1, floor: "G", specify: "Hall", height_inches: 10, length_inches: 10 });
  await ins("measurement_estimate_links", { measurement_item_id: ids.measurement_items, estimate_id });
  return ids;
}
