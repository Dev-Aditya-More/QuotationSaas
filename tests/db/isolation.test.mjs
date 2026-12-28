import { test, before } from "node:test";
import assert from "node:assert/strict";
import { BUSINESS_TABLES, addOwner, addUser, as, freshDb, seedAll } from "./setup.mjs";

let db, a, b, stranger, idsA, idsB, tables, views;

before(async () => {
  db = await freshDb();
  a = await addOwner(db, "a@test.in");
  b = await addOwner(db, "b@test.in");
  stranger = await addUser(db, "nobody@test.in"); // signed in, no business yet
  idsA = await seedAll(db, a);
  idsB = await seedAll(db, b);
  const q = (kind) => db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = $1", [kind]);
  tables = (await q("r")).rows.map((r) => r.relname);
  views = (await q("v")).rows.map((r) => r.relname);
});

test("every public table is a known one, has row security on, and requires business_id", async () => {
  assert.deepEqual([...tables].sort(), [...BUSINESS_TABLES, "businesses", "memberships", "print_settings"].sort());
  const off = await db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity");
  assert.deepEqual(off.rows, []);
  const nullable = await db.query("select table_name from information_schema.columns where table_schema='public' and column_name='business_id' and is_nullable='YES' and table_name = any($1)", [tables]);
  assert.deepEqual(nullable.rows, []);
});

test("every unique rule is per business, so a duplicate error can't reveal another business's data", async () => {
  const { rows } = await db.query(`
    select i.indexrelid::regclass::text as name from pg_index i join pg_class c on c.oid = i.indrelid
    where c.relnamespace = 'public'::regnamespace and i.indisunique and not i.indisprimary
      and not exists (select 1 from pg_attribute x where x.attrelid = i.indrelid and x.attnum = any(i.indkey) and x.attname = 'business_id')`);
  assert.deepEqual(rows, []);
});

test("every view runs with the reader's own rights", async () => {
  assert.equal(views.length, 5);
  const { rows } = await db.query("select relname from pg_class where relnamespace='public'::regnamespace and relkind='v' and not coalesce('security_invoker=on' = any(reloptions), false)");
  assert.deepEqual(rows, []);
});

test("every foreign key between business tables carries business_id", async () => {
  const { rows } = await db.query(`
    select c.conname from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and c.confrelid <> 'public.businesses'::regclass and c.confrelid <> 'auth.users'::regclass
      and not exists (select 1 from unnest(c.conkey) k join pg_attribute x on x.attrelid = c.conrelid and x.attnum = k where x.attname = 'business_id')`);
  assert.deepEqual(rows, []);
});

test("reading: each business sees its own row and none of the other's", async () => {
  for (const t of BUSINESS_TABLES) {
    const all = (await as(db, a, `select id, business_id from public.${t}`)).rows;
    assert.ok(all.some((r) => r.id === idsA[t]), `${t}: own row is missing`);
    assert.ok(all.every((r) => r.business_id === a.businessId), `${t}: leaked rows`);
    assert.equal((await as(db, a, `select 1 from public.${t} where id = $1`, [idsB[t]])).rows.length, 0, t);
  }
});

test("reading through views: only own parties and transactions", async () => {
  const ownIds = new Set(Object.values(idsA));
  const key = { client_balances: "client_id", labour_balances: "labourer_id", vendor_balances: "vendor_id", all_transactions: "id", party_last_txn: "entity_id" };
  for (const v of views) {
    const { rows } = await as(db, a, `select ${key[v]} as k from public.${v}`);
    assert.ok(rows.length > 0, `${v} is empty`);
    assert.ok(rows.every((r) => ownIds.has(r.k)), `${v} leaked`);
  }
  const bal = await as(db, a, "select total_work, total_paid, total_discount, balance from public.client_balances");
  assert.deepEqual(Object.values(bal.rows[0]).map(Number), [1000, 400, 100, 500]);
});

test("updating and deleting the other business's rows changes nothing", async () => {
  for (const t of BUSINESS_TABLES) {
    const up = await as(db, a, `update public.${t} set id = id where id = $1 returning id`, [idsB[t]]);
    assert.equal(up.rows.length, 0, `${t}: updated a foreign row`);
    const del = await as(db, a, `delete from public.${t} where id = $1 returning id`, [idsB[t]]);
    assert.equal(del.rows.length, 0, `${t}: deleted a foreign row`);
    assert.equal((await db.query(`select 1 from public.${t} where id = $1`, [idsB[t]])).rows.length, 1, `${t}: foreign row is gone`);
  }
});

test("rows cannot be moved or inserted into the other business", async () => {
  for (const t of BUSINESS_TABLES) {
    await assert.rejects(as(db, a, `update public.${t} set business_id = $1 where id = $2`, [b.businessId, idsA[t]]), /row-level security|foreign key/, t);
  }
  await assert.rejects(as(db, a, "insert into public.clients (business_id, name) values ($1, 'x')", [b.businessId]), /row-level security/);
});

test("rows cannot be linked to the other business's rows, through any foreign key", async () => {
  const { rows: fks } = await db.query(`
    select c.conrelid::regclass::text as t, c.confrelid::regclass::text as target,
           (select x.attname from unnest(c.conkey) k join pg_attribute x on x.attrelid = c.conrelid and x.attnum = k where x.attname <> 'business_id') as col
    from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and c.confrelid <> 'public.businesses'::regclass and c.confrelid <> 'auth.users'::regclass`);
  assert.ok(fks.length >= 30, `only ${fks.length} foreign keys found`);
  for (const { t, target, col } of fks) {
    await assert.rejects(as(db, a, `update ${t} set ${col} = $1 where id = $2`, [idsB[target], idsA[t]]), /foreign key/, `${t}.${col}`);
  }
});

test("the other business's profile, members and print look are out of reach", async () => {
  await as(db, b, "insert into public.print_settings (accent) values ('#000000')");
  assert.equal((await as(db, a, "select * from public.print_settings")).rows.length, 0);
  assert.deepEqual((await as(db, a, "select id from public.businesses")).rows, [{ id: a.businessId }]);
  assert.deepEqual((await as(db, a, "select user_id from public.memberships")).rows, [{ user_id: a.id }]);
  assert.equal((await as(db, a, "update public.businesses set upi_id = 'thief@upi' where id = $1 returning id", [b.businessId])).rows.length, 0);
});

test("nobody can change memberships or business ids directly", async () => {
  await assert.rejects(as(db, a, "update public.memberships set business_id = $1", [b.businessId]), /permission denied/);
  await assert.rejects(as(db, stranger, "insert into public.memberships (user_id, business_id, role) values ($1, $2, 'owner')", [stranger.id, b.businessId]), /permission denied/);
  await assert.rejects(as(db, a, "delete from public.memberships"), /permission denied/);
  await assert.rejects(as(db, a, "insert into public.businesses (name) values ('x')"), /permission denied/);
  await assert.rejects(as(db, a, "delete from public.businesses"), /permission denied/);
});

test("a signed-in user without a business sees nothing and can add nothing", async () => {
  for (const t of [...tables, ...views]) assert.equal((await as(db, stranger, `select * from public.${t}`)).rows.length, 0, t);
  await assert.rejects(as(db, stranger, "insert into public.clients (name) values ('x')"), /null value|row-level security/);
});

test("signed-out visitors have no access to any table, view or function", async () => {
  for (const t of [...tables, ...views]) await assert.rejects(as(db, null, `select * from public.${t}`), /permission denied/, t);
  const { rows } = await db.query("select proname from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and has_function_privilege('anon', oid, 'execute')");
  assert.deepEqual(rows, []);
});

test("no one but the database owner can truncate", async () => {
  for (const t of tables) await assert.rejects(as(db, a, `truncate public.${t} cascade`), /permission denied/, t);
});

test("the same document number, year label and catalog item can exist in both businesses, once each", async () => {
  await assert.rejects(as(db, a, "insert into public.quotations (no, client_id) values ('2026/27-001', $1)", [idsA.clients]), /duplicate key/);
  // seedAll already used identical numbers for both businesses.
});
