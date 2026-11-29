-- System admin: suspend / delete businesses and see their members.
-- Run once after manager-phase5.sql. Safe to run again.

alter table public.businesses add column if not exists suspended_at timestamptz;

-- A suspended business is frozen: the owner loses access to the team and its data,
-- nobody can join, and manager actions fail. Employees keep recording their own hours.
create or replace function public.tc_owns_business(b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.businesses where id = b and owner_id = (select auth.uid()) and suspended_at is null);
$$;

create or replace function public.tc_owner_can_see(b uuid, member uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.businesses bz
    join public.business_members m on m.business_id = bz.id and m.user_id = member
    where bz.id = b and bz.owner_id = (select auth.uid()) and bz.suspended_at is null
      and (m.status = 'active' or m.keep_history)
  );
$$;

create or replace function public.join_business(p_code text, p_display_name text)
returns table (id uuid, name text) language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  select * into b from public.businesses where join_code = upper(trim(p_code));
  if b.id is null then raise exception 'invalid code'; end if;
  if b.suspended_at is not null then raise exception 'business suspended'; end if;
  if b.owner_id = (select auth.uid()) then raise exception 'owner cannot join own business'; end if;
  insert into public.business_members (business_id, user_id, display_name)
  values (b.id, (select auth.uid()), coalesce(p_display_name, ''))
  on conflict (business_id, user_id)
  do update set status = 'active', left_at = null, keep_history = true, display_name = excluded.display_name;
  return query select b.id, b.name;
end;
$$;

-- No background alerts for a suspended business.
create or replace function public.business_pending_count(p_business uuid, p_token text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.business_secrets s join public.businesses b on b.id = s.business_id
                 where s.business_id = p_business and s.notify_token = p_token and b.suspended_at is null)
    then (select count(*)::int from public.shifts where business_id = p_business and approval = 'pending')
    when exists (select 1 from public.business_secrets where business_id = p_business and notify_token = p_token)
    then 0
  end;
$$;

-- Overview now includes the suspension state.
drop function if exists public.admin_businesses();
create function public.admin_businesses()
returns table (
  id uuid, name text, join_code text, created_at timestamptz, suspended_at timestamptz,
  owner_name text, owner_username text,
  employees integer, working_now integer, pending integer, last_activity timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select b.id, b.name, b.join_code, b.created_at, b.suspended_at,
    coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), r.display_name, '') as owner_name,
    split_part(u.email, '@', 1) as owner_username,
    (select count(*)::int from public.business_members m where m.business_id = b.id and m.status = 'active'),
    (select count(distinct s.user_id)::int from public.shifts s where s.business_id = b.id and s.end_ms is null and not s.deleted),
    (select count(*)::int from public.shifts s where s.business_id = b.id and s.approval = 'pending'),
    (select max(s.server_updated_at) from public.shifts s where s.business_id = b.id)
  from public.businesses b
  join auth.users u on u.id = b.owner_id
  left join public.business_requests r on r.user_id = b.owner_id
  order by b.created_at desc;
end;
$$;

-- Members of a business (names only — no hours or wages).
create or replace function public.admin_business_members(p_business uuid)
returns table (
  user_id uuid, display_name text, nickname text, username text,
  status text, joined_at timestamptz, left_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select m.user_id,
    coalesce(nullif(m.display_name, ''), u.raw_user_meta_data->>'display_name', '') as display_name,
    m.nickname, split_part(u.email, '@', 1) as username, m.status, m.joined_at, m.left_at
  from public.business_members m
  join auth.users u on u.id = m.user_id
  where m.business_id = p_business
  order by m.status, m.joined_at;
end;
$$;

create or replace function public.admin_set_business_suspended(p_business uuid, p_suspended boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  update public.businesses
  set suspended_at = case when p_suspended then coalesce(suspended_at, now()) end
  where id = p_business;
  if not found then raise exception 'business not found'; end if;
end;
$$;

-- Deletes the business. Employees keep all their hours as a regular personal employer.
create or replace function public.admin_delete_business(p_business uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  owner uuid;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  select owner_id into owner from public.businesses where id = p_business;
  if owner is null then raise exception 'business not found'; end if;

  perform set_config('tc.allow_business_change', 'on', true);
  perform set_config('tc.manager_action', 'on', true);
  -- Pending changes are accepted as they are; bump updated_at so every device pulls the change.
  update public.shifts
  set business_id = null, approval = 'approved', pending_prev = null,
      updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business;
  update public.employers
  set business_id = null, rates_locked = false, updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business;
  perform set_config('tc.allow_business_change', 'off', true);
  perform set_config('tc.manager_action', 'off', true);

  delete from public.businesses where id = p_business;  -- members, approvals, audit, secrets cascade
  -- The owner may ask to open a business again.
  delete from public.business_requests where user_id = owner;
end;
$$;

revoke all on function public.admin_businesses(), public.admin_business_members(uuid),
  public.admin_set_business_suspended(uuid, boolean), public.admin_delete_business(uuid) from public, anon;
grant execute on function public.admin_businesses(), public.admin_business_members(uuid),
  public.admin_set_business_suspended(uuid, boolean), public.admin_delete_business(uuid) to authenticated;
