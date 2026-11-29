-- Manager mode, phases 2-4: manager-set rates, approvals for manual changes,
-- manager corrections with history, month approval (lock).
-- Run once in the Supabase SQL Editor after manager-phase1.sql. Safe to run again.

alter table public.shifts add column if not exists approval text not null default 'approved';
alter table public.shifts add column if not exists pending_prev jsonb;
alter table public.shifts add column if not exists manager_edited boolean not null default false;
do $$ begin
  alter table public.shifts add constraint shifts_approval_check check (approval in ('approved', 'pending'));
exception when duplicate_object then null; end $$;

alter table public.business_members add column if not exists rates jsonb not null default '[]'::jsonb;
alter table public.employers add column if not exists rates_locked boolean not null default false;

create table if not exists public.month_approvals (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  month       text not null check (month ~ '^\d{4}-\d{2}$'),
  approved_at timestamptz not null default now(),
  primary key (business_id, user_id, month)
);

create table if not exists public.shift_audit (
  id          bigserial primary key,
  shift_id    uuid not null,
  business_id uuid not null references public.businesses (id) on delete cascade,
  changed_by  uuid not null,
  action      text not null,
  before      jsonb,
  after       jsonb,
  at          timestamptz not null default now()
);
create index if not exists shift_audit_shift_idx on public.shift_audit (shift_id);

alter table public.month_approvals enable row level security;
alter table public.shift_audit enable row level security;

drop policy if exists "approvals visible to employee and owner" on public.month_approvals;
create policy "approvals visible to employee and owner" on public.month_approvals
  for select to authenticated using (user_id = (select auth.uid()) or public.tc_owns_business(business_id));

drop policy if exists "audit visible to owner and employee" on public.shift_audit;
create policy "audit visible to owner and employee" on public.shift_audit
  for select to authenticated using (
    public.tc_owns_business(business_id)
    or exists (select 1 from public.shifts s where s.id = shift_id and s.user_id = (select auth.uid()))
  );

grant select on public.month_approvals, public.shift_audit to authenticated;
revoke all on public.month_approvals, public.shift_audit from anon;

-- Helpers ------------------------------------------------------------------

create or replace function public.tc_now_ms() returns bigint language sql volatile as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;

-- Local (Israel) date / month of an epoch-ms timestamp.
create or replace function public.tc_day(ms bigint) returns text language sql immutable as $$
  select to_char(to_timestamp(ms / 1000.0) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD');
$$;

-- Rate in effect on the entry's date, from a [{from, rate}] history.
create or replace function public.tc_rate_for(rates jsonb, start_ms bigint) returns numeric language sql immutable as $$
  select coalesce(
    (select (e->>'rate')::numeric from jsonb_array_elements(rates) e
      where e->>'from' <= public.tc_day(start_ms) order by e->>'from' desc limit 1),
    (select (e->>'rate')::numeric from jsonb_array_elements(rates) e order by e->>'from' asc limit 1)
  );
$$;

create or replace function public.tc_month_locked(b uuid, u uuid, ms bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.month_approvals where business_id = b and user_id = u and month = left(public.tc_day(ms), 7));
$$;

-- Employee-side rules for business shifts (skipped inside manager RPCs) -----
create or replace function public.tc_shift_business_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  member_rates jsonb;
  now_ms bigint := public.tc_now_ms();
  changed boolean;
begin
  if current_setting('tc.manager_action', true) = 'on' or new.business_id is null then
    return new;
  end if;

  -- Approved months are locked for the employee: ignore the write.
  if public.tc_month_locked(new.business_id, new.user_id, new.start_ms)
     or (tg_op = 'UPDATE' and public.tc_month_locked(old.business_id, old.user_id, old.start_ms)) then
    return null;
  end if;

  -- Manager-set rates win over the employee's own.
  select rates into member_rates from public.business_members where business_id = new.business_id and user_id = new.user_id;
  if member_rates is not null and jsonb_array_length(member_rates) > 0 then
    new.rate := public.tc_rate_for(member_rates, new.start_ms);
  end if;

  if tg_op = 'INSERT' then
    new.manager_edited := false;
    -- A finished entry added after the fact (not the live clock) needs approval.
    if new.end_ms is not null and new.end_ms < now_ms - 300000 then
      new.approval := 'pending';
      new.pending_prev := '{"new": true}'::jsonb;
      new.updated_at := new.updated_at + 1;
    else
      new.approval := 'approved';
      new.pending_prev := null;
    end if;
    return new;
  end if;

  -- UPDATE: editing times of a finished entry, or deleting it, needs approval.
  changed := new.start_ms is distinct from old.start_ms
          or (old.end_ms is not null and new.end_ms is distinct from old.end_ms)
          or (new.deleted and not old.deleted);
  new.manager_edited := old.manager_edited;
  if changed then
    new.approval := 'pending';
    new.pending_prev := coalesce(old.pending_prev,
      jsonb_build_object('start_ms', old.start_ms, 'end_ms', old.end_ms, 'deleted', old.deleted));
    -- Make every device pull the new status.
    new.updated_at := greatest(new.updated_at, old.updated_at) + 1;
  else
    new.approval := old.approval;
    new.pending_prev := old.pending_prev;
  end if;
  return new;
end;
$$;
-- Name sorts between shifts_business_from_employer and shifts_sync_guard (triggers fire alphabetically).
drop trigger if exists shifts_business_rules on public.shifts;
create trigger shifts_business_rules before insert or update on public.shifts
  for each row execute function public.tc_shift_business_rules();

-- Employees cannot change a manager-set rate on a linked employer.
create or replace function public.tc_employer_rates_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('tc.manager_action', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and old.rates_locked and new.business_id is not null then
    new.rates := old.rates;
    new.rates_locked := true;
  elsif tg_op = 'INSERT' then
    new.rates_locked := false;
  end if;
  return new;
end;
$$;
drop trigger if exists employers_rates_guard on public.employers;
create trigger employers_rates_guard before insert or update on public.employers
  for each row execute function public.tc_employer_rates_guard();

-- Manager RPCs -------------------------------------------------------------

create or replace function public.tc_require_owner_of_shift(p_id uuid) returns public.shifts
language plpgsql security definer set search_path = '' as $$
declare s public.shifts;
begin
  select * into s from public.shifts where id = p_id;
  if s.id is null or s.business_id is null or not public.tc_owns_business(s.business_id) then
    raise exception 'not allowed';
  end if;
  return s;
end;
$$;

create or replace function public.approve_shift(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.shifts;
begin
  s := public.tc_require_owner_of_shift(p_id);
  perform set_config('tc.manager_action', 'on', true);
  update public.shifts set approval = 'approved', pending_prev = null,
    updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  insert into public.shift_audit (shift_id, business_id, changed_by, action, before, after)
  values (p_id, s.business_id, (select auth.uid()), 'approve', s.pending_prev, null);
end;
$$;

create or replace function public.reject_shift(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.shifts; prev jsonb;
begin
  s := public.tc_require_owner_of_shift(p_id);
  prev := s.pending_prev;
  perform set_config('tc.manager_action', 'on', true);
  if prev is null then
    raise exception 'nothing pending';
  elsif prev ? 'new' then
    -- A rejected new entry is removed.
    update public.shifts set deleted = true, approval = 'approved', pending_prev = null,
      updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  else
    update public.shifts set start_ms = (prev->>'start_ms')::bigint,
      end_ms = nullif(prev->>'end_ms', '')::bigint, deleted = (prev->>'deleted')::boolean,
      approval = 'approved', pending_prev = null,
      updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  end if;
  insert into public.shift_audit (shift_id, business_id, changed_by, action, before, after)
  values (p_id, s.business_id, (select auth.uid()), 'reject',
          jsonb_build_object('start_ms', s.start_ms, 'end_ms', s.end_ms, 'deleted', s.deleted), prev);
end;
$$;

create or replace function public.manager_edit_shift(p_id uuid, p_start bigint, p_end bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.shifts; r jsonb;
begin
  s := public.tc_require_owner_of_shift(p_id);
  if p_end is not null and p_end <= p_start then raise exception 'end before start'; end if;
  select rates into r from public.business_members where business_id = s.business_id and user_id = s.user_id;
  perform set_config('tc.manager_action', 'on', true);
  update public.shifts set start_ms = p_start, end_ms = p_end, deleted = false,
    rate = case when r is not null and jsonb_array_length(r) > 0 then public.tc_rate_for(r, p_start) else rate end,
    approval = 'approved', pending_prev = null, manager_edited = true,
    updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  insert into public.shift_audit (shift_id, business_id, changed_by, action, before, after)
  values (p_id, s.business_id, (select auth.uid()), 'edit',
          jsonb_build_object('start_ms', s.start_ms, 'end_ms', s.end_ms),
          jsonb_build_object('start_ms', p_start, 'end_ms', p_end));
end;
$$;

-- Manager sets a rate effective from a date; re-prices the employee's business entries.
create or replace function public.set_member_rate(p_business uuid, p_user uuid, p_from text, p_rate numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare r jsonb; now_ms bigint := public.tc_now_ms();
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  if p_from !~ '^\d{4}-\d{2}-\d{2}$' or p_rate < 0 then raise exception 'invalid rate'; end if;
  select rates into r from public.business_members where business_id = p_business and user_id = p_user;
  -- First manager rate: start from the employee's existing history so earlier entries keep their rates.
  if r is null or jsonb_array_length(r) = 0 then
    select coalesce(rates, '[]'::jsonb) into r from public.employers
    where business_id = p_business and user_id = p_user and not deleted
    order by updated_at desc limit 1;
  end if;
  select coalesce(jsonb_agg(e order by e->>'from'), '[]'::jsonb) into r from (
    select e from jsonb_array_elements(coalesce(r, '[]'::jsonb)) e where e->>'from' <> p_from
    union all select jsonb_build_object('from', p_from, 'rate', p_rate)
  ) t;
  update public.business_members set rates = r where business_id = p_business and user_id = p_user;
  perform set_config('tc.manager_action', 'on', true);
  update public.shifts set rate = public.tc_rate_for(r, start_ms), updated_at = greatest(updated_at + 1, now_ms)
    where business_id = p_business and user_id = p_user and rate is distinct from public.tc_rate_for(r, start_ms);
  update public.employers set rates = r,
    rates_locked = true, updated_at = greatest(updated_at + 1, now_ms)
    where business_id = p_business and user_id = p_user;
end;
$$;

create or replace function public.set_month_approval(p_business uuid, p_user uuid, p_month text, p_approved boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  if p_approved then
    insert into public.month_approvals (business_id, user_id, month) values (p_business, p_user, p_month)
    on conflict do nothing;
  else
    delete from public.month_approvals where business_id = p_business and user_id = p_user and month = p_month;
  end if;
end;
$$;

revoke all on function public.approve_shift(uuid), public.reject_shift(uuid), public.manager_edit_shift(uuid, bigint, bigint),
  public.set_member_rate(uuid, uuid, text, numeric), public.set_month_approval(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.approve_shift(uuid), public.reject_shift(uuid), public.manager_edit_shift(uuid, bigint, bigint),
  public.set_member_rate(uuid, uuid, text, numeric), public.set_month_approval(uuid, uuid, text, boolean) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'month_approvals') then
    alter publication supabase_realtime add table public.month_approvals;
  end if;
end $$;
