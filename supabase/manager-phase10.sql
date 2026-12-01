-- Phase 10: manager actions on entries, feedback to employees, correction requests, bulk approvals,
-- breaks, pay rules (overtime / Shabbat), announcements, work schedule, app config (minimum version).
-- Run once after manager-phase9.sql. Safe to run again.

-- ---- Columns ---------------------------------------------------------------

-- The manager's last decision on an entry, shown to the employee
-- ('approved' | 'rejected' | 'edited' | 'added' | 'deleted'); cleared when the employee changes it again.
alter table public.shifts add column if not exists decision text;
alter table public.shifts add column if not exists decision_at bigint;
-- Unpaid break inside the entry, in minutes.
alter table public.shifts add column if not exists break_min integer not null default 0;
do $$ begin
  alter table public.shifts add constraint shifts_break_check check (break_min >= 0 and break_min <= 1440);
exception when duplicate_object then null; end $$;

-- Pay rules: {"overtime":true,"dayHours":8.6,"ot1":1.25,"ot2":1.5,"ot1Hours":2,"shabbat":true,"shabbatRate":1.5}
alter table public.employers add column if not exists pay_rules jsonb;
alter table public.businesses add column if not exists pay_rules jsonb;

-- ---- Employee-side rules (redefined: breaks count as a change, a new change clears the decision) ----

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
    new.decision := null;
    new.decision_at := null;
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

  -- UPDATE: editing times or the break of a finished entry, or deleting it, needs approval.
  changed := new.start_ms is distinct from old.start_ms
          or (old.end_ms is not null and new.end_ms is distinct from old.end_ms)
          or (old.end_ms is not null and new.break_min is distinct from old.break_min)
          or (new.deleted and not old.deleted);
  new.manager_edited := old.manager_edited;
  if changed then
    new.approval := 'pending';
    new.pending_prev := coalesce(old.pending_prev,
      jsonb_build_object('start_ms', old.start_ms, 'end_ms', old.end_ms, 'deleted', old.deleted, 'break_min', old.break_min));
    new.decision := null;
    new.decision_at := null;
    -- Make every device pull the new status.
    new.updated_at := greatest(new.updated_at, old.updated_at) + 1;
  else
    new.approval := old.approval;
    new.pending_prev := old.pending_prev;
    new.decision := old.decision;
    new.decision_at := old.decision_at;
  end if;
  return new;
end;
$$;

-- Pay rules of a managed employer follow the business.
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
  if new.business_id is not null and exists (select 1 from public.businesses where id = new.business_id and pay_rules is not null) then
    new.pay_rules := (select pay_rules from public.businesses where id = new.business_id);
  end if;
  return new;
end;
$$;

-- ---- Decisions (redefined to record the decision for the employee) ----------

create or replace function public.approve_shift(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.shifts;
begin
  s := public.tc_require_owner_of_shift(p_id);
  if s.approval <> 'pending' then return; end if;
  perform set_config('tc.manager_action', 'on', true);
  update public.shifts set approval = 'approved', pending_prev = null,
    decision = 'approved', decision_at = public.tc_now_ms(),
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
      decision = 'rejected', decision_at = public.tc_now_ms(),
      updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  else
    update public.shifts set start_ms = (prev->>'start_ms')::bigint,
      end_ms = nullif(prev->>'end_ms', '')::bigint, deleted = (prev->>'deleted')::boolean,
      break_min = coalesce((prev->>'break_min')::int, break_min),
      approval = 'approved', pending_prev = null,
      decision = 'rejected', decision_at = public.tc_now_ms(),
      updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  end if;
  insert into public.shift_audit (shift_id, business_id, changed_by, action, before, after)
  values (p_id, s.business_id, (select auth.uid()), 'reject',
          jsonb_build_object('start_ms', s.start_ms, 'end_ms', s.end_ms, 'deleted', s.deleted), prev);
end;
$$;

drop function if exists public.manager_edit_shift(uuid, bigint, bigint);
create or replace function public.manager_edit_shift(p_id uuid, p_start bigint, p_end bigint, p_break integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.shifts; r jsonb;
begin
  s := public.tc_require_owner_of_shift(p_id);
  if p_end is not null and p_end <= p_start then raise exception 'end before start'; end if;
  select rates into r from public.business_members where business_id = s.business_id and user_id = s.user_id;
  perform set_config('tc.manager_action', 'on', true);
  update public.shifts set start_ms = p_start, end_ms = p_end, deleted = false,
    break_min = coalesce(p_break, break_min),
    rate = case when r is not null and jsonb_array_length(r) > 0 then public.tc_rate_for(r, p_start) else rate end,
    approval = 'approved', pending_prev = null, manager_edited = true,
    decision = 'edited', decision_at = public.tc_now_ms(),
    updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  insert into public.shift_audit (shift_id, business_id, changed_by, action, before, after)
  values (p_id, s.business_id, (select auth.uid()), 'edit',
          jsonb_build_object('start_ms', s.start_ms, 'end_ms', s.end_ms, 'break_min', s.break_min),
          jsonb_build_object('start_ms', p_start, 'end_ms', p_end, 'break_min', coalesce(p_break, s.break_min)));
end;
$$;

-- The manager adds an entry for an employee (e.g. forgot to clock in).
create or replace function public.manager_add_shift(p_business uuid, p_user uuid, p_start bigint, p_end bigint,
  p_break integer default 0, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  emp public.employers;
  r jsonb;
  new_id uuid := gen_random_uuid();
  now_ms bigint := public.tc_now_ms();
  v_rate numeric;
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  if p_end is null or p_end <= p_start then raise exception 'end before start'; end if;
  select * into emp from public.employers
  where business_id = p_business and user_id = p_user and not deleted order by updated_at desc limit 1;
  if emp.id is null then raise exception 'employer not found'; end if;
  select rates into r from public.business_members where business_id = p_business and user_id = p_user;
  v_rate := coalesce(public.tc_rate_for(case when r is not null and jsonb_array_length(r) > 0 then r else emp.rates end, p_start), 0);
  perform set_config('tc.manager_action', 'on', true);
  insert into public.shifts (id, user_id, employer_id, start_ms, end_ms, rate, note, break_min, created_at, updated_at, deleted,
    approval, manager_edited, decision, decision_at)
  values (new_id, p_user, emp.id, p_start, p_end, v_rate, nullif(trim(coalesce(p_note, '')), ''), greatest(coalesce(p_break, 0), 0),
    now_ms, now_ms, false, 'approved', true, 'added', now_ms);
  insert into public.shift_audit (shift_id, business_id, changed_by, action, before, after)
  values (new_id, p_business, (select auth.uid()), 'add', null,
          jsonb_build_object('start_ms', p_start, 'end_ms', p_end, 'break_min', p_break));
  return new_id;
end;
$$;

create or replace function public.manager_delete_shift(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.shifts;
begin
  s := public.tc_require_owner_of_shift(p_id);
  perform set_config('tc.manager_action', 'on', true);
  update public.shifts set deleted = true, approval = 'approved', pending_prev = null, manager_edited = true,
    decision = 'deleted', decision_at = public.tc_now_ms(),
    updated_at = greatest(updated_at + 1, public.tc_now_ms()) where id = p_id;
  insert into public.shift_audit (shift_id, business_id, changed_by, action, before, after)
  values (p_id, s.business_id, (select auth.uid()), 'delete',
          jsonb_build_object('start_ms', s.start_ms, 'end_ms', s.end_ms), null);
end;
$$;

-- ---- Bulk approvals --------------------------------------------------------

create or replace function public.approve_shifts(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare i uuid; n integer := 0;
begin
  foreach i in array coalesce(p_ids, '{}') loop
    perform public.approve_shift(i);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.set_month_approvals(p_business uuid, p_users uuid[], p_month text, p_approved boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  if p_month !~ '^\d{4}-\d{2}$' then raise exception 'invalid month'; end if;
  foreach u in array coalesce(p_users, '{}') loop
    if p_approved then
      insert into public.month_approvals (business_id, user_id, month) values (p_business, u, p_month) on conflict do nothing;
    else
      delete from public.month_approvals where business_id = p_business and user_id = u and month = p_month;
    end if;
  end loop;
end;
$$;

-- ---- Removing an employee --------------------------------------------------

create or replace function public.remove_member(p_business uuid, p_user uuid, p_keep_history boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare now_ms bigint := public.tc_now_ms();
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  update public.business_members set status = 'left', left_at = now(), keep_history = p_keep_history
  where business_id = p_business and user_id = p_user;
  perform set_config('tc.manager_action', 'on', true);
  update public.employers set business_id = null, rates_locked = false, updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business and user_id = p_user;
  perform set_config('tc.allow_business_change', 'on', true);
  -- Pending changes are accepted as they are; the employee keeps all hours.
  update public.shifts set approval = 'approved', pending_prev = null,
    business_id = case when p_keep_history then business_id else null end,
    updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business and user_id = p_user;
  perform set_config('tc.allow_business_change', 'off', true);
end;
$$;

-- ---- Correction requests (employee → manager, e.g. for an approved month) ----

create table if not exists public.correction_requests (
  id          bigserial primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  month       text not null check (month ~ '^\d{4}-\d{2}$'),
  message     text not null default '',
  status      text not null default 'open' check (status in ('open', 'done')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists correction_requests_business_idx on public.correction_requests (business_id, status);
alter table public.correction_requests enable row level security;
drop policy if exists "requests visible to employee and owner" on public.correction_requests;
create policy "requests visible to employee and owner" on public.correction_requests
  for select to authenticated using (user_id = (select auth.uid()) or public.tc_owns_business(business_id));
grant select on public.correction_requests to authenticated;
revoke all on public.correction_requests from anon;

create or replace function public.request_correction(p_business uuid, p_month text, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.business_members
                 where business_id = p_business and user_id = (select auth.uid()) and status = 'active') then
    raise exception 'not a member';
  end if;
  if p_month !~ '^\d{4}-\d{2}$' then raise exception 'invalid month'; end if;
  insert into public.correction_requests (business_id, user_id, month, message)
  values (p_business, (select auth.uid()), p_month, left(coalesce(trim(p_message), ''), 1000));
end;
$$;

-- Closes a request; optionally reopens (un-approves) the month so the employee can fix it.
create or replace function public.resolve_correction(p_id bigint, p_unlock boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.correction_requests;
begin
  select * into r from public.correction_requests where id = p_id;
  if r.id is null or not public.tc_owns_business(r.business_id) then raise exception 'not allowed'; end if;
  update public.correction_requests set status = 'done', resolved_at = now() where id = p_id;
  if p_unlock then
    delete from public.month_approvals where business_id = r.business_id and user_id = r.user_id and month = r.month;
  end if;
end;
$$;

-- Background check: pending changes + open requests.
create or replace function public.business_pending_count(p_business uuid, p_token text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.business_secrets where business_id = p_business and notify_token = p_token)
    then (select count(*)::int from public.shifts where business_id = p_business and approval = 'pending')
       + (select count(*)::int from public.correction_requests where business_id = p_business and status = 'open')
  end;
$$;

-- ---- Pay rules set by the manager ------------------------------------------

create or replace function public.set_business_pay_rules(p_business uuid, p_rules jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare now_ms bigint := public.tc_now_ms();
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  update public.businesses set pay_rules = p_rules where id = p_business;
  perform set_config('tc.manager_action', 'on', true);
  update public.employers set pay_rules = p_rules, updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business;
end;
$$;

-- ---- Announcements ---------------------------------------------------------

create table if not exists public.business_announcements (
  id          bigserial primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  message     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists business_announcements_idx on public.business_announcements (business_id, created_at desc);
alter table public.business_announcements enable row level security;
drop policy if exists "announcements visible to members and owner" on public.business_announcements;
create policy "announcements visible to members and owner" on public.business_announcements
  for select to authenticated using (
    public.tc_owns_business(business_id)
    or exists (select 1 from public.business_members m
               where m.business_id = business_announcements.business_id and m.user_id = (select auth.uid()) and m.status = 'active')
  );
drop policy if exists "owner posts announcements" on public.business_announcements;
create policy "owner posts announcements" on public.business_announcements
  for insert to authenticated with check (public.tc_owns_business(business_id));
drop policy if exists "owner deletes announcements" on public.business_announcements;
create policy "owner deletes announcements" on public.business_announcements
  for delete to authenticated using (public.tc_owns_business(business_id));
grant select, insert, delete on public.business_announcements to authenticated;
grant usage on sequence public.business_announcements_id_seq to authenticated;
revoke all on public.business_announcements from anon;

-- System-wide messages from the admin ('all' or 'managers').
create table if not exists public.app_announcements (
  id         bigserial primary key,
  audience   text not null default 'all' check (audience in ('all', 'managers')),
  message    text not null,
  created_at timestamptz not null default now()
);
alter table public.app_announcements enable row level security;
drop policy if exists "app announcements readable" on public.app_announcements;
create policy "app announcements readable" on public.app_announcements
  for select to authenticated using (
    audience = 'all' or public.tc_is_admin()
    or exists (select 1 from public.businesses where owner_id = (select auth.uid()))
  );
drop policy if exists "admin manages app announcements" on public.app_announcements;
create policy "admin manages app announcements" on public.app_announcements
  for all to authenticated using (public.tc_is_admin()) with check (public.tc_is_admin());
grant select, insert, delete on public.app_announcements to authenticated;
grant usage on sequence public.app_announcements_id_seq to authenticated;
revoke all on public.app_announcements from anon;

-- App configuration (e.g. min_version), readable by everyone, written by the admin.
create table if not exists public.app_config (
  key   text primary key,
  value text not null default ''
);
alter table public.app_config enable row level security;
drop policy if exists "config readable" on public.app_config;
create policy "config readable" on public.app_config for select to anon, authenticated using (true);
drop policy if exists "admin writes config" on public.app_config;
create policy "admin writes config" on public.app_config
  for all to authenticated using (public.tc_is_admin()) with check (public.tc_is_admin());
grant select on public.app_config to anon, authenticated;
grant insert, update, delete on public.app_config to authenticated;

-- ---- Work schedule ---------------------------------------------------------

create table if not exists public.shift_plans (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  day         text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'),
  start_time  text not null check (start_time ~ '^\d{2}:\d{2}$'),
  end_time    text not null check (end_time ~ '^\d{2}:\d{2}$'),
  note        text not null default ''
);
create index if not exists shift_plans_idx on public.shift_plans (business_id, day);
alter table public.shift_plans enable row level security;
drop policy if exists "plans visible to employee and owner" on public.shift_plans;
create policy "plans visible to employee and owner" on public.shift_plans
  for select to authenticated using (user_id = (select auth.uid()) or public.tc_owns_business(business_id));
drop policy if exists "owner manages plans" on public.shift_plans;
create policy "owner manages plans" on public.shift_plans
  for all to authenticated using (public.tc_owns_business(business_id)) with check (public.tc_owns_business(business_id));
grant select, insert, update, delete on public.shift_plans to authenticated;
revoke all on public.shift_plans from anon;

-- ---- Grants and realtime ---------------------------------------------------

revoke all on function public.manager_edit_shift(uuid, bigint, bigint, integer),
  public.manager_add_shift(uuid, uuid, bigint, bigint, integer, text), public.manager_delete_shift(uuid),
  public.approve_shifts(uuid[]), public.set_month_approvals(uuid, uuid[], text, boolean),
  public.remove_member(uuid, uuid, boolean), public.request_correction(uuid, text, text),
  public.resolve_correction(bigint, boolean), public.set_business_pay_rules(uuid, jsonb) from public, anon;
grant execute on function public.manager_edit_shift(uuid, bigint, bigint, integer),
  public.manager_add_shift(uuid, uuid, bigint, bigint, integer, text), public.manager_delete_shift(uuid),
  public.approve_shifts(uuid[]), public.set_month_approvals(uuid, uuid[], text, boolean),
  public.remove_member(uuid, uuid, boolean), public.request_correction(uuid, text, text),
  public.resolve_correction(bigint, boolean), public.set_business_pay_rules(uuid, jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'correction_requests') then
    alter publication supabase_realtime add table public.correction_requests;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'business_announcements') then
    alter publication supabase_realtime add table public.business_announcements;
  end if;
end $$;
