-- Actions that must not be left to the browser: registration, PIN lock, reset, AI limits.
-- All run as the database owner, so each one checks who is calling before doing anything.

create table private.catalog_templates (
  trade text not null,            -- a trade from businesses.trade, or 'all'
  category text not null,
  value text not null,
  position integer not null,
  primary key (trade, category, value)
);

create table private.app_locks (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);

create table private.pin_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  failures integer not null default 0,
  locked_until timestamptz
);

create table private.ai_usage (
  business_id uuid not null references public.businesses(id) on delete cascade,
  day date not null,
  used integer not null default 0,
  primary key (business_id, day)
);

-- ============================================================
-- Registration: business, owner, financial year and starter lists, all or nothing.
-- ============================================================
create function public.create_business(p_name text, p_phone text, p_trade text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_year int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.memberships where user_id = auth.uid()) then
    raise exception 'This login already has a business';
  end if;

  insert into public.businesses (name, phone, trade, email, uses_labour, uses_measurements)
  values (trim(p_name), nullif(trim(p_phone), ''), p_trade, auth.jwt() ->> 'email', p_trade <> 'general', p_trade = 'glass')
  returning id into v_business;

  insert into public.memberships (user_id, business_id, role) values (auth.uid(), v_business, 'owner');

  -- Indian financial year: April to March.
  v_year := extract(year from v_today)::int - case when extract(month from v_today) < 4 then 1 else 0 end;
  insert into public.financial_years (business_id, label, start_date, end_date, is_active)
  values (v_business, format('FY %s-%s', v_year, lpad(((v_year + 1) % 100)::text, 2, '0')),
          make_date(v_year, 4, 1), make_date(v_year + 1, 3, 31), true);

  insert into public.item_catalog (business_id, category, value, position)
  select v_business, category, value, position from private.catalog_templates where trade in ('all', p_trade);

  return v_business;
end $$;

-- ============================================================
-- PIN lock
-- ============================================================
create function private.check_pin(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hash text;
  v_try private.pin_attempts;
begin
  select pin_hash into v_hash from private.app_locks where business_id = private.current_business_id();
  if v_hash is null then return '{"ok": true}'; end if;

  insert into private.pin_attempts (user_id) values (auth.uid()) on conflict do nothing;
  select * into v_try from private.pin_attempts where user_id = auth.uid() for update;
  if v_try.locked_until > now() then
    return jsonb_build_object('ok', false, 'wait_seconds', ceil(extract(epoch from v_try.locked_until - now())));
  end if;

  if extensions.crypt(coalesce(p_pin, ''), v_hash) = v_hash then
    update private.pin_attempts set failures = 0, locked_until = null where user_id = auth.uid();
    return '{"ok": true}';
  end if;

  -- Five wrong tries in a row: wait 15 minutes.
  update private.pin_attempts
     set failures = case when v_try.failures + 1 >= 5 then 0 else v_try.failures + 1 end,
         locked_until = case when v_try.failures + 1 >= 5 then now() + interval '15 minutes' end
   where user_id = auth.uid();
  return '{"ok": false}';
end $$;

-- What every page needs to know before it opens, in one round trip.
create function public.session_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'business_id', m.business_id,
    'role', m.role,
    'pin_version', (select extract(epoch from l.updated_at)::text from private.app_locks l where l.business_id = m.business_id)
  )
  from public.memberships m where m.user_id = auth.uid()
$$;

create function public.verify_pin(p_pin text) returns jsonb
language sql security definer set search_path = '' as $$ select private.check_pin(p_pin) $$;

create function public.set_pin(p_new text, p_current text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not private.is_owner() then raise exception 'Only the owner can change the PIN'; end if;
  if p_new !~ '^[0-9]{4,8}$' then raise exception 'PIN must be 4-8 digits'; end if;
  v := private.check_pin(p_current);
  if not (v ->> 'ok')::boolean then return v; end if;
  insert into private.app_locks (business_id, pin_hash)
  values (private.current_business_id(), extensions.crypt(p_new, extensions.gen_salt('bf', 8)))
  on conflict (business_id) do update set pin_hash = excluded.pin_hash, updated_at = clock_timestamp();
  return '{"ok": true}';
end $$;

create function public.remove_pin(p_current text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not private.is_owner() then raise exception 'Only the owner can remove the PIN'; end if;
  v := private.check_pin(p_current);
  if (v ->> 'ok')::boolean then
    delete from private.app_locks where business_id = private.current_business_id();
  end if;
  return v;
end $$;

-- Forgotten PIN: the owner may clear it within 10 minutes of typing the account password.
create function public.forgot_pin() returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_signed_in timestamptz;
begin
  if not private.is_owner() then return false; end if;
  select max(to_timestamp((a ->> 'timestamp')::bigint)) into v_signed_in
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
   where jsonb_typeof(a) = 'object' and a ->> 'method' = 'password';
  if v_signed_in is null or v_signed_in < now() - interval '10 minutes' then return false; end if;
  delete from private.app_locks where business_id = private.current_business_id();
  delete from private.pin_attempts where user_id = auth.uid();
  return true;
end $$;

-- ============================================================
-- Owner-only reset, in one transaction: either everything goes or nothing does.
-- ============================================================
create function public.reset_business_data() returns void
language plpgsql security definer set search_path = '' as $$
declare
  b uuid := private.current_business_id();
  t text;
begin
  if b is null or not private.is_owner() then raise exception 'Only the owner can delete all data'; end if;
  foreach t in array array[
    'measurement_estimate_links','measurement_items','measurements','gst_invoices','estimates','quotations',
    'client_payments','client_work','labour_payments','labour_work','vendor_payments','vendor_bills',
    'projects','clients','labourers','vendors'
  ] loop
    execute format('delete from public.%I where business_id = $1', t) using b;
  end loop;
end $$;

-- ============================================================
-- AI allowance: returns false once today's limit for the business is used up.
-- ============================================================
create function public.use_ai_credit() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  b uuid := private.current_business_id();
  v_used integer;
begin
  if b is null then return false; end if;
  insert into private.ai_usage as u (business_id, day, used)
  values (b, (now() at time zone 'Asia/Kolkata')::date, 1)
  on conflict (business_id, day) do update set used = u.used + 1
  returning used into v_used;
  return v_used <= 100;
end $$;

-- New functions are callable by everyone by default (Supabase also grants anon directly): close that, then open
-- only what a signed-in user needs.
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on function private.check_pin(text), private.unconfirm_detail_sheet(), private.touch_updated_at(),
  private.stamp_created_by() from public;
grant execute on function
  public.create_business(text, text, text), public.session_context(), public.verify_pin(text),
  public.set_pin(text, text), public.remove_pin(text), public.forgot_pin(), public.reset_business_data(),
  public.use_ai_credit()
to authenticated;
