-- Multi-tenant base schema. Run once, in order, on a NEW Supabase project (Postgres 15+).
-- Never run this on the original single-business (Ashwin) database.
--
-- How isolation works:
--   * every business table has business_id, filled from the signed-in user's membership;
--   * row level security compares it with private.current_business_id() on every read and write;
--   * foreign keys include business_id, so a row can never point at another business's row.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
grant usage on schema private to authenticated;

-- ============================================================
-- 1. TENANTS
-- ============================================================
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  trade text not null default 'general' check (trade in ('glass', 'interior', 'civil', 'general')),
  phone text,
  email text,
  address text,
  gstin text check (gstin is null or gstin ~ '^[0-9A-Z]{15}$'),
  -- Small resized image kept inline, so printing never waits on another server.
  logo text check (logo is null or (length(logo) <= 200000 and logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  bank_account_name text,
  bank_name text,
  bank_account_no text,
  bank_ifsc text,
  upi_id text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$'),
  -- Up to 4 characters: with /2026/27-001 that is the 16 a GST invoice number may have.
  invoice_prefix text not null default 'INV' check (invoice_prefix ~ '^[A-Z0-9-]{1,4}$'),
  bill_prefix text not null default 'BOS' check (bill_prefix ~ '^[A-Z0-9-]{1,4}$'),
  quote_terms text,
  uses_labour boolean not null default true,
  uses_measurements boolean not null default true,
  created_at timestamptz not null default now(),
  check (invoice_prefix <> bill_prefix)
);

-- user_id is the primary key: one login belongs to exactly one business.
create table public.memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now()
);
create index idx_memberships_business on public.memberships(business_id);

create function private.current_business_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select business_id from public.memberships where user_id = auth.uid()
$$;

create function private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where user_id = auth.uid() and role = 'owner')
$$;

revoke all on function private.current_business_id(), private.is_owner() from public;
grant execute on function private.current_business_id(), private.is_owner() to authenticated;

-- ============================================================
-- 2. BUSINESS DATA
-- ============================================================
create table public.financial_years (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  label text not null,
  start_date date not null,
  end_date date not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, label)
);
create unique index financial_years_one_active on public.financial_years(business_id) where is_active;

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  name text not null,
  phone text,
  address text,
  notes text,
  gstin text,
  work_status text,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);

create table public.labourers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  name text not null,
  phone text,
  default_rate numeric(12,2),
  notes text,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  name text not null,
  phone text,
  category text,
  notes text,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  client_id uuid,
  financial_year_id uuid,
  name text not null,
  site_address text,
  status text not null default 'ongoing',
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, client_id) references public.clients(business_id, id) on delete set null (client_id),
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id)
);

create table public.client_work (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  client_id uuid not null,
  project_id uuid,
  financial_year_id uuid,
  bill_no text,
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),
  work_date date not null default current_date,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  foreign key (business_id, client_id) references public.clients(business_id, id) on delete cascade,
  foreign key (business_id, project_id) references public.projects(business_id, id) on delete set null (project_id),
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id)
);

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  no text not null,
  doc_date date not null default current_date,
  client_id uuid not null,
  financial_year_id uuid,
  site_name text,
  work_type text,
  note text,
  terms text,
  lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  unique (business_id, no),
  foreign key (business_id, client_id) references public.clients(business_id, id) on delete cascade,
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id)
);

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  no text not null,
  doc_date date not null default current_date,
  client_id uuid not null,
  financial_year_id uuid,
  site_name text,
  work_type text,
  note text,
  lines jsonb not null default '[]'::jsonb,
  subtotal numeric(14,2) not null default 0,
  discount_pct numeric(6,2) not null default 0,
  discount numeric(14,2) not null default 0,
  after_discount numeric(14,2) not null default 0,
  transport numeric(14,2) not null default 0,
  hamali numeric(14,2) not null default 0,
  taxable numeric(14,2) not null default 0,
  gst_rate numeric(5,2) not null default 0,
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  source_quote_id uuid,
  confirmed_at timestamptz,          -- set = this estimate is a Detail Sheet
  client_work_id uuid,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  unique (business_id, no),
  foreign key (business_id, client_id) references public.clients(business_id, id) on delete cascade,
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id),
  foreign key (business_id, source_quote_id) references public.quotations(business_id, id) on delete set null (source_quote_id),
  foreign key (business_id, client_work_id) references public.client_work(business_id, id) on delete set null (client_work_id)
);

create table public.gst_invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  no text not null,
  doc_date date not null default current_date,
  client_id uuid not null,
  estimate_id uuid,
  estimate_no text,
  financial_year_id uuid,
  invoice_type text not null default 'GST' check (invoice_type in ('GST', 'Non-GST')),
  site_name text,
  work_type text,
  client_mobile text,
  client_address text,
  client_gstin text,
  lines jsonb not null default '[]'::jsonb,
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  transport numeric(14,2) not null default 0,
  hamali numeric(14,2) not null default 0,
  taxable numeric(14,2) not null default 0,
  gst_rate numeric(5,2) not null default 0,
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  received numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  unique (business_id, no),
  foreign key (business_id, client_id) references public.clients(business_id, id) on delete cascade,
  foreign key (business_id, estimate_id) references public.estimates(business_id, id) on delete set null (estimate_id),
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id)
);
create unique index gst_invoices_one_per_estimate on public.gst_invoices(business_id, estimate_id) where estimate_id is not null;

create table public.client_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  client_id uuid not null,
  project_id uuid,
  financial_year_id uuid,
  client_work_id uuid,
  estimate_id uuid,
  amount numeric(12,2) not null check (amount >= 0),
  discount_amount numeric(12,2) not null default 0,
  payment_date date not null default current_date,
  note text,
  payment_mode text,
  is_refund boolean not null default false,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  foreign key (business_id, client_id) references public.clients(business_id, id) on delete cascade,
  foreign key (business_id, project_id) references public.projects(business_id, id) on delete set null (project_id),
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id),
  foreign key (business_id, client_work_id) references public.client_work(business_id, id) on delete set null (client_work_id),
  foreign key (business_id, estimate_id) references public.estimates(business_id, id) on delete set null (estimate_id)
);

create table public.labour_work (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  labourer_id uuid not null,
  project_id uuid,
  financial_year_id uuid,
  estimate_id uuid,
  work_item text,
  site_location text,
  client_name text,
  description text not null,
  quantity numeric(12,2) not null default 1,
  rate numeric(12,2) not null default 0,
  amount numeric(12,2) not null check (amount >= 0),
  work_date date not null default current_date,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  foreign key (business_id, labourer_id) references public.labourers(business_id, id) on delete cascade,
  foreign key (business_id, project_id) references public.projects(business_id, id) on delete set null (project_id),
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id),
  foreign key (business_id, estimate_id) references public.estimates(business_id, id) on delete set null (estimate_id)
);

create table public.labour_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  labourer_id uuid not null,
  financial_year_id uuid,
  amount numeric(12,2) not null check (amount >= 0),
  payment_date date not null default current_date,
  note text,
  payment_mode text,
  entry_type text not null default 'Payment',
  is_refund boolean not null default false,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  foreign key (business_id, labourer_id) references public.labourers(business_id, id) on delete cascade,
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id)
);

create table public.vendor_bills (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  vendor_id uuid not null,
  project_id uuid,
  financial_year_id uuid,
  bill_no text,
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),
  vendor_gstin text,
  taxable_amount numeric(12,2),
  gst_amount numeric(12,2),
  bill_date date not null default current_date,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  foreign key (business_id, vendor_id) references public.vendors(business_id, id) on delete cascade,
  foreign key (business_id, project_id) references public.projects(business_id, id) on delete set null (project_id),
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id)
);

create table public.vendor_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  vendor_id uuid not null,
  financial_year_id uuid,
  vendor_bill_id uuid,
  amount numeric(12,2) not null check (amount >= 0),
  payment_date date not null default current_date,
  note text,
  payment_mode text,
  is_refund boolean not null default false,
  created_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  foreign key (business_id, vendor_id) references public.vendors(business_id, id) on delete cascade,
  foreign key (business_id, financial_year_id) references public.financial_years(business_id, id) on delete set null (financial_year_id),
  foreign key (business_id, vendor_bill_id) references public.vendor_bills(business_id, id) on delete set null (vendor_bill_id)
);

create table public.item_catalog (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  category text not null,
  value text not null,
  position integer,
  created_at timestamptz not null default now()
);
create unique index item_catalog_unique on public.item_catalog(business_id, category, lower(value));

create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  client_id uuid not null,
  site_name text not null default '',
  measurement_date date not null default current_date,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  foreign key (business_id, client_id) references public.clients(business_id, id) on delete cascade
);

create table public.measurement_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  measurement_id uuid not null,
  serial_number integer not null check (serial_number > 0),
  floor text not null check (length(trim(floor)) > 0),
  specify text not null check (length(trim(specify)) > 0),
  custom_location text,
  product_type text not null default '',
  unit text not null default 'Sq.Ft.',
  height_inches numeric(10,3) not null,
  length_inches numeric(10,3) not null check (length_inches > 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  unique (business_id, id),
  constraint measurement_items_serial_unique unique (business_id, measurement_id, serial_number),
  constraint measurement_items_height_inches_check
    check ((unit = 'Rft.' and height_inches >= 0) or (unit <> 'Rft.' and height_inches > 0)),
  foreign key (business_id, measurement_id) references public.measurements(business_id, id) on delete cascade
);

create table public.measurement_estimate_links (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default private.current_business_id() references public.businesses(id) on delete cascade,
  measurement_item_id uuid not null,
  estimate_id uuid not null,
  linked_at timestamptz not null default now(),
  constraint measurement_estimate_links_unique unique (business_id, measurement_item_id, estimate_id),
  foreign key (business_id, measurement_item_id) references public.measurement_items(business_id, id) on delete cascade,
  foreign key (business_id, estimate_id) references public.estimates(business_id, id) on delete cascade
);

create table public.print_settings (
  business_id uuid primary key default private.current_business_id() references public.businesses(id) on delete cascade,
  invoice_layout text not null default 'divine',
  accent text not null default '#f7941d',
  accent2 text not null default '#1c3f94',
  invoice_toggles jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- ============================================================
-- 3. INDEXES (foreign keys and the month / party lookups)
-- ============================================================
create index idx_projects_client on public.projects(business_id, client_id);
create index idx_projects_fy on public.projects(business_id, financial_year_id);
create index idx_client_work_client on public.client_work(business_id, client_id);
create index idx_client_work_project on public.client_work(business_id, project_id);
create index idx_client_work_fy on public.client_work(business_id, financial_year_id);
create index idx_client_work_date on public.client_work(business_id, work_date);
create index idx_client_payments_client on public.client_payments(business_id, client_id);
create index idx_client_payments_project on public.client_payments(business_id, project_id);
create index idx_client_payments_fy on public.client_payments(business_id, financial_year_id);
create index idx_client_payments_work on public.client_payments(business_id, client_work_id);
create index idx_client_payments_estimate on public.client_payments(business_id, estimate_id);
create index idx_client_payments_date on public.client_payments(business_id, payment_date);
create index idx_labour_work_labourer on public.labour_work(business_id, labourer_id);
create index idx_labour_work_project on public.labour_work(business_id, project_id);
create index idx_labour_work_fy on public.labour_work(business_id, financial_year_id);
create index idx_labour_work_estimate on public.labour_work(business_id, estimate_id);
create index idx_labour_work_date on public.labour_work(business_id, work_date);
create index idx_labour_payments_labourer on public.labour_payments(business_id, labourer_id);
create index idx_labour_payments_fy on public.labour_payments(business_id, financial_year_id);
create index idx_labour_payments_date on public.labour_payments(business_id, payment_date);
create index idx_vendor_bills_vendor on public.vendor_bills(business_id, vendor_id);
create index idx_vendor_bills_project on public.vendor_bills(business_id, project_id);
create index idx_vendor_bills_fy on public.vendor_bills(business_id, financial_year_id);
create index idx_vendor_bills_date on public.vendor_bills(business_id, bill_date);
create index idx_vendor_payments_vendor on public.vendor_payments(business_id, vendor_id);
create index idx_vendor_payments_fy on public.vendor_payments(business_id, financial_year_id);
create index idx_vendor_payments_bill on public.vendor_payments(business_id, vendor_bill_id);
create index idx_vendor_payments_date on public.vendor_payments(business_id, payment_date);
create index idx_quotations_client on public.quotations(business_id, client_id);
create index idx_quotations_fy on public.quotations(business_id, financial_year_id);
create index idx_estimates_client on public.estimates(business_id, client_id);
create index idx_estimates_fy on public.estimates(business_id, financial_year_id);
create index idx_estimates_quote on public.estimates(business_id, source_quote_id);
create index idx_estimates_work on public.estimates(business_id, client_work_id);
create index idx_invoices_client on public.gst_invoices(business_id, client_id);
create index idx_invoices_fy on public.gst_invoices(business_id, financial_year_id);
create index idx_measurements_client on public.measurements(business_id, client_id);
create index idx_measurement_links_estimate on public.measurement_estimate_links(business_id, estimate_id);

-- ============================================================
-- 4. VIEWS (security_invoker: the reader's own row rules apply)
-- ============================================================
create view public.client_balances with (security_invoker = on) as
select c.id as client_id, c.name,
  coalesce(w.total_work, 0) as total_work,
  coalesce(p.total_paid, 0) as total_paid,
  coalesce(w.total_work, 0) - coalesce(p.total_paid, 0) - coalesce(p.total_discount, 0) as balance,
  coalesce(p.total_discount, 0) as total_discount
from public.clients c
left join (select client_id, sum(amount) as total_work from public.client_work group by client_id) w on w.client_id = c.id
left join (
  select client_id,
    sum(case when is_refund then -amount else amount end) as total_paid,
    sum(case when is_refund then 0 else discount_amount end) as total_discount
  from public.client_payments group by client_id
) p on p.client_id = c.id;

create view public.labour_balances with (security_invoker = on) as
select l.id as labourer_id, l.name,
  coalesce(w.total_work, 0) as total_work,
  coalesce(p.total_paid, 0) as total_paid,
  coalesce(w.total_work, 0) - coalesce(p.total_paid, 0) as balance
from public.labourers l
left join (select labourer_id, sum(amount) as total_work from public.labour_work group by labourer_id) w on w.labourer_id = l.id
left join (
  select labourer_id, sum(case when is_refund then -amount else amount end) as total_paid
  from public.labour_payments group by labourer_id
) p on p.labourer_id = l.id;

create view public.vendor_balances with (security_invoker = on) as
select v.id as vendor_id, v.name,
  coalesce(b.total_billed, 0) as total_billed,
  coalesce(p.total_paid, 0) as total_paid,
  coalesce(b.total_billed, 0) - coalesce(p.total_paid, 0) as balance
from public.vendors v
left join (select vendor_id, sum(amount) as total_billed from public.vendor_bills group by vendor_id) b on b.vendor_id = v.id
left join (
  select vendor_id, sum(case when is_refund then -amount else amount end) as total_paid
  from public.vendor_payments group by vendor_id
) p on p.vendor_id = v.id;

create view public.all_transactions with (security_invoker = on) as
select id, 'client_work' as kind, client_id as entity_id, project_id, financial_year_id,
       description, amount, work_date as txn_date, created_at, created_by,
       false as is_refund, null::text as payment_mode, bill_no as note
from public.client_work
union all
select id, 'client_payment', client_id, project_id, financial_year_id,
       coalesce(note, case when is_refund then 'Refund' else 'Payment received' end),
       amount, payment_date, created_at, created_by, is_refund, payment_mode, note
from public.client_payments
union all
select id, 'labour_work', labourer_id, project_id, financial_year_id,
       description, amount, work_date, created_at, created_by, false, null::text, null::text
from public.labour_work
union all
select id, 'labour_payment', labourer_id, null::uuid, financial_year_id,
       coalesce(note, case when is_refund then 'Refund' else 'Payment made' end),
       amount, payment_date, created_at, created_by, is_refund, payment_mode, note
from public.labour_payments
union all
select id, 'vendor_bill', vendor_id, project_id, financial_year_id,
       description, amount, bill_date, created_at, created_by, false, null::text, bill_no
from public.vendor_bills
union all
select id, 'vendor_payment', vendor_id, null::uuid, financial_year_id,
       coalesce(note, case when is_refund then 'Refund' else 'Payment made' end),
       amount, payment_date, created_at, created_by, is_refund, payment_mode, note
from public.vendor_payments;

create view public.party_last_txn with (security_invoker = on) as
select distinct on (entity_id) entity_id, kind, amount, txn_date, is_refund, note
from public.all_transactions
order by entity_id, txn_date desc, created_at desc;

-- ============================================================
-- 5. TRIGGERS
-- ============================================================
-- Deleting a Detail Sheet's ledger entry turns it back into a plain estimate.
create function private.unconfirm_detail_sheet() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.estimates set confirmed_at = null, client_work_id = null where client_work_id = old.id;
  return old;
end $$;
create trigger client_work_unconfirm_detail_sheet before delete on public.client_work
  for each row execute function private.unconfirm_detail_sheet();

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger trg_measurements_touch before update on public.measurements
  for each row execute function private.touch_updated_at();
create trigger trg_measurement_items_touch before update on public.measurement_items
  for each row execute function private.touch_updated_at();

-- "Added by" is taken from the login, whatever the caller sends, and never changes afterwards.
create function private.stamp_created_by() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
  elsif auth.uid() is not null then
    new.created_by := auth.jwt() ->> 'email';
  end if;
  return new;
end $$;

-- ============================================================
-- 6. ROW LEVEL SECURITY + GRANTS
-- ============================================================
revoke all on all tables in schema public from anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'financial_years','clients','labourers','vendors','projects','client_work','client_payments',
    'labour_work','labour_payments','vendor_bills','vendor_payments','quotations','estimates',
    'gst_invoices','item_catalog','measurements','measurement_items','measurement_estimate_links'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy tenant_all on public.%I for all to authenticated
      using (business_id = (select private.current_business_id()))
      with check (business_id = (select private.current_business_id()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;

  foreach t in array array[
    'client_work','client_payments','labour_work','labour_payments','vendor_bills','vendor_payments',
    'quotations','estimates','gst_invoices','measurements','measurement_items'
  ] loop
    execute format('create trigger stamp_created_by before insert or update on public.%I
      for each row execute function private.stamp_created_by()', t);
  end loop;
end $$;

grant select on public.client_balances, public.labour_balances, public.vendor_balances,
  public.all_transactions, public.party_last_txn to authenticated;

-- The profile: everyone in the business reads it, only the owner changes it.
alter table public.businesses enable row level security;
create policy read_own on public.businesses for select to authenticated
  using (id = (select private.current_business_id()));
create policy owner_update on public.businesses for update to authenticated
  using (id = (select private.current_business_id()) and (select private.is_owner()))
  with check (id = (select private.current_business_id()));
grant select on public.businesses to authenticated;
grant update (name, trade, phone, email, address, gstin, logo, bank_account_name, bank_name, bank_account_no,
  bank_ifsc, upi_id, invoice_prefix, bill_prefix, quote_terms, uses_labour, uses_measurements)
  on public.businesses to authenticated;

-- Memberships are read-only here; only create_business() writes them.
alter table public.memberships enable row level security;
create policy read_own on public.memberships for select to authenticated
  using (business_id = (select private.current_business_id()));
grant select on public.memberships to authenticated;

alter table public.print_settings enable row level security;
create policy read_own on public.print_settings for select to authenticated
  using (business_id = (select private.current_business_id()));
create policy owner_insert on public.print_settings for insert to authenticated
  with check (business_id = (select private.current_business_id()) and (select private.is_owner()));
create policy owner_update on public.print_settings for update to authenticated
  using (business_id = (select private.current_business_id()) and (select private.is_owner()))
  with check (business_id = (select private.current_business_id()));
grant select, insert, update on public.print_settings to authenticated;
