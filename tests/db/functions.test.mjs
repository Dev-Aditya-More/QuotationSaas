import { test, before } from "node:test";
import assert from "node:assert/strict";
import { BUSINESS_TABLES, addOwner, addUser, as, freshDb, seedAll } from "./setup.mjs";

let db, a, b, staff;
const call = async (user, sql, params) => Object.values((await as(db, user, `select ${sql}`, params)).rows[0])[0];
const count = async (t, businessId) => (await db.query(`select count(*)::int as n from public.${t} where business_id = $1`, [businessId])).rows[0].n;

before(async () => {
  db = await freshDb();
  a = await addOwner(db, "a@test.in");
  b = await addOwner(db, "b@test.in", "general");
  staff = await addUser(db, "staff@test.in");
  await db.query("insert into public.memberships (user_id, business_id, role) values ($1, $2, 'staff')", [staff.id, a.businessId]);
});

test("registering creates the owner, an active year and lists for the trade; twice is refused", async () => {
  assert.deepEqual((await as(db, a, "select role from public.memberships where user_id = $1", [a.id])).rows, [{ role: "owner" }]);
  assert.equal((await as(db, a, "select 1 from public.financial_years where is_active and current_date between start_date - 1 and end_date + 1")).rows.length, 1);
  assert.ok((await as(db, a, "select 1 from public.item_catalog where category = 'glass'")).rows.length > 50);
  assert.equal((await as(db, b, "select 1 from public.item_catalog where category = 'glass'")).rows.length, 0);
  assert.ok((await as(db, b, "select 1 from public.item_catalog where category = 'floor'")).rows.length > 5);
  await assert.rejects(call(a, "public.create_business('Again', '', 'glass')"), /already has a business/);
});

test("a failed registration leaves nothing behind", async () => {
  const u = await addUser(db, "bad@test.in");
  const before = (await db.query("select count(*)::int n from public.businesses")).rows[0].n;
  await assert.rejects(call(u, "public.create_business('  ', '', 'glass')"));
  await assert.rejects(call(u, "public.create_business('X', '', 'bakery')"));
  assert.equal((await db.query("select count(*)::int n from public.businesses")).rows[0].n, before);
});

test("staff work on data but cannot touch the profile, print look, PIN or reset", async () => {
  await as(db, staff, "insert into public.clients (name) values ('By staff')");
  assert.equal((await as(db, a, "select 1 from public.clients where name = 'By staff'")).rows.length, 1);
  assert.equal((await as(db, staff, "update public.businesses set bank_account_no = '1' returning id")).rows.length, 0);
  await assert.rejects(as(db, staff, "insert into public.print_settings (accent) values ('#111111')"), /row-level security/);
  await assert.rejects(call(staff, "public.set_pin('1234', null)"), /Only the owner/);
  await assert.rejects(call(staff, "public.reset_business_data()"), /Only the owner/);
});

test("created_by comes from the login and cannot be forged or changed", async () => {
  const { rows } = await as(db, a, `insert into public.client_work (client_id, description, amount, created_by)
    select id, 'w', 5, 'forged@test.in' from public.clients limit 1 returning id, created_by`);
  assert.equal(rows[0].created_by, "a@test.in");
  const up = await as(db, a, "update public.client_work set created_by = 'x' where id = $1 returning created_by", [rows[0].id]);
  assert.equal(up.rows[0].created_by, "a@test.in");
});

test("PIN: set, check, change, lock out after five wrong tries, separate per business", async () => {
  assert.equal((await call(a, "public.session_context()")).pin_version, null);
  assert.deepEqual(await call(a, "public.set_pin('1234', null)"), { ok: true });
  assert.ok((await call(a, "public.session_context()")).pin_version);
  assert.equal((await call(b, "public.session_context()")).pin_version, null);
  assert.deepEqual(await call(a, "public.verify_pin('1234')"), { ok: true });
  assert.deepEqual(await call(a, "public.set_pin('5678', '0000')"), { ok: false });
  assert.deepEqual(await call(a, "public.remove_pin(null)"), { ok: false });
  for (let i = 0; i < 3; i++) assert.equal((await call(a, "public.verify_pin('9999')")).ok, false);
  const locked = await call(a, "public.verify_pin('1234')");
  assert.equal(locked.ok, false);
  assert.ok(locked.wait_seconds > 800);
  assert.deepEqual(await call(staff, "public.verify_pin('1234')"), { ok: true }, "one user's mistakes must not lock another out");
  await assert.rejects(as(db, a, "select * from private.app_locks"), /permission denied/);
});

test("forgotten PIN needs a password typed in the last 10 minutes, and the owner", async () => {
  const at = (min, method = "password") => ({ claims: { amr: [{ method, timestamp: Math.floor(Date.now() / 1000) - min * 60 }] } });
  assert.equal(await call(a, "public.forgot_pin()"), false);
  assert.equal(await call({ ...a, ...at(30) }, "public.forgot_pin()"), false);
  assert.equal(await call({ ...a, ...at(1, "otp") }, "public.forgot_pin()"), false);
  assert.equal(await call({ ...staff, ...at(1) }, "public.forgot_pin()"), false);
  assert.equal(await call({ ...a, ...at(1) }, "public.forgot_pin()"), true);
  assert.equal((await call(a, "public.session_context()")).pin_version, null);
});

test("deleting a Detail Sheet's ledger entry turns it back into an estimate", async () => {
  const ids = await seedAll(db, b);
  await as(db, b, "delete from public.client_work where id = $1", [ids.client_work]);
  const { rows } = await as(db, b, "select confirmed_at, client_work_id, business_id from public.estimates where id = $1", [ids.estimates]);
  assert.deepEqual(rows, [{ confirmed_at: null, client_work_id: null, business_id: b.businessId }]);
});

test("reset clears only the caller's business and keeps its years and lists", async () => {
  await seedAll(db, a);
  const kept = ["financial_years", "item_catalog"];
  await call(a, "public.reset_business_data()");
  for (const t of BUSINESS_TABLES) {
    const n = await count(t, a.businessId);
    if (kept.includes(t)) assert.ok(n > 0, t);
    else assert.equal(n, 0, t);
    if (t !== "client_work") assert.ok((await count(t, b.businessId)) > 0, `${t}: the other business lost data`);
  }
});

test("AI allowance stops at 100 a day per business", async () => {
  await db.query("insert into private.ai_usage (business_id, day, used) values ($1, (now() at time zone 'Asia/Kolkata')::date, 99)", [a.businessId]);
  assert.equal(await call(a, "public.use_ai_credit()"), true);
  assert.equal(await call(staff, "public.use_ai_credit()"), false);
  assert.equal(await call(b, "public.use_ai_credit()"), true);
});
