-- System admin: create users' businesses, businesses without a manager, set a business's manager,
-- add employees to a business, and log users created by the admin.
-- Run once after manager-phase7.sql. Safe to run again.

-- A business may exist without a manager until the admin assigns one.
alter table public.businesses alter column owner_id drop not null;

create or replace function public.tc_check_new_owner(p_owner uuid, p_business uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = p_owner) then raise exception 'user not found'; end if;
  if exists (select 1 from public.businesses where owner_id = p_owner and id is distinct from p_business) then
    raise exception 'already owns a business';
  end if;
  if p_business is not null and exists (
    select 1 from public.business_members where business_id = p_business and user_id = p_owner and status = 'active'
  ) then
    raise exception 'owner is a member';
  end if;
end;
$$;
revoke all on function public.tc_check_new_owner(uuid, uuid) from public, anon, authenticated;

create or replace function public.admin_create_business(p_name text, p_owner uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare code text; bid uuid;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'name required'; end if;
  if p_owner is not null then perform public.tc_check_new_owner(p_owner, null); end if;
  loop
    code := upper(substr(md5(random()::text), 1, 3)) || '-' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from public.businesses where join_code = code);
  end loop;
  insert into public.businesses (owner_id, name, join_code) values (p_owner, trim(p_name), code) returning id into bid;
  if p_owner is not null then
    delete from public.business_requests where user_id = p_owner and status = 'pending';
  end if;
  perform public.tc_audit('create_business', trim(p_name), coalesce(public.tc_username(p_owner), ''));
  return bid;
end;
$$;

-- Sets (or removes, with null) the business's manager.
create or replace function public.admin_set_business_owner(p_business uuid, p_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare bname text;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  select name into bname from public.businesses where id = p_business;
  if bname is null then raise exception 'business not found'; end if;
  if p_owner is not null then perform public.tc_check_new_owner(p_owner, p_business); end if;
  update public.businesses set owner_id = p_owner where id = p_business;
  perform public.tc_audit(case when p_owner is null then 'remove_owner' else 'set_owner' end, bname, coalesce(public.tc_username(p_owner), ''));
end;
$$;

-- Adds a user as an employee. With p_employer, one of the user's own employers is linked to the business
-- (its past hours move to the manager); otherwise a new employer named after the business is created.
drop function if exists public.admin_add_member(uuid, uuid, numeric);
create or replace function public.admin_add_member(p_business uuid, p_user uuid, p_rate numeric, p_employer uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses;
  e public.employers;
  dname text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  select * into b from public.businesses where id = p_business;
  if b.id is null then raise exception 'business not found'; end if;
  if b.owner_id = p_user then raise exception 'owner cannot join own business'; end if;
  select coalesce(raw_user_meta_data->>'display_name', '') into dname from auth.users where id = p_user;
  if dname is null then raise exception 'user not found'; end if;
  if p_employer is not null then
    select * into e from public.employers where id = p_employer and user_id = p_user and not deleted;
    if e.id is null then raise exception 'employer not found'; end if;
    if e.business_id is not null and e.business_id <> p_business then raise exception 'employer linked'; end if;
  end if;

  insert into public.business_members (business_id, user_id, display_name)
  values (p_business, p_user, dname)
  on conflict (business_id, user_id)
  do update set status = 'active', left_at = null, keep_history = true;

  if p_employer is not null then
    -- Linking brings the employer's past entries along (employers_business_propagate).
    update public.employers set business_id = p_business, updated_at = greatest(updated_at + 1, now_ms)
    where id = p_employer;
  elsif not exists (select 1 from public.employers where user_id = p_user and business_id = p_business and not deleted) then
    insert into public.employers (id, user_id, name, employee_name, rates, created_at, updated_at, business_id)
    values (gen_random_uuid(), p_user, b.name, dname,
            jsonb_build_array(jsonb_build_object('from', '1970-01-01', 'rate', coalesce(p_rate, 0))),
            now_ms, now_ms, p_business);
  end if;
  perform public.tc_audit('add_member', b.name, coalesce(public.tc_username(p_user), ''));
end;
$$;

-- A user's employers (names and entry counts only), for linking one to a business.
create or replace function public.admin_user_employers(p_user uuid)
returns table (id uuid, name text, entries integer, business_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select e.id, e.name, (select count(*)::int from public.shifts s where s.employer_id = e.id and not s.deleted), e.business_id
  from public.employers e where e.user_id = p_user and not e.deleted order by e.created_at;
end;
$$;

-- Users are created by the app (regular sign-up); this records it in the admin log.
create or replace function public.admin_note_user_created(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  perform public.tc_audit('create_user', coalesce(public.tc_username(p_user), ''));
end;
$$;

-- Delete works for a business without a manager too.
create or replace function public.admin_delete_business(p_business uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  owner uuid;
  bname text;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  select owner_id, name into owner, bname from public.businesses where id = p_business;
  if bname is null then raise exception 'business not found'; end if;

  perform set_config('tc.allow_business_change', 'on', true);
  perform set_config('tc.manager_action', 'on', true);
  update public.shifts
  set business_id = null, approval = 'approved', pending_prev = null,
      updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business;
  update public.employers
  set business_id = null, rates_locked = false, updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business;
  perform set_config('tc.allow_business_change', 'off', true);
  perform set_config('tc.manager_action', 'off', true);

  delete from public.businesses where id = p_business;
  if owner is not null then delete from public.business_requests where user_id = owner; end if;
  perform public.tc_audit('delete_business', bname, coalesce(public.tc_username(owner), ''));
end;
$$;

-- Overview: businesses without a manager are listed too.
drop function if exists public.admin_businesses();
create function public.admin_businesses()
returns table (
  id uuid, name text, join_code text, created_at timestamptz, suspended_at timestamptz,
  owner_id uuid, owner_name text, owner_username text, owner_last_seen timestamptz,
  employees integer, working_now integer, pending integer, last_activity timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select b.id, b.name, b.join_code, b.created_at, b.suspended_at, b.owner_id,
    coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), r.display_name, '') as owner_name,
    coalesce(split_part(u.email, '@', 1), '') as owner_username,
    p.last_seen,
    (select count(*)::int from public.business_members m where m.business_id = b.id and m.status = 'active'),
    (select count(distinct s.user_id)::int from public.shifts s where s.business_id = b.id and s.end_ms is null and not s.deleted),
    (select count(*)::int from public.shifts s where s.business_id = b.id and s.approval = 'pending'),
    (select max(s.server_updated_at) from public.shifts s where s.business_id = b.id)
  from public.businesses b
  left join auth.users u on u.id = b.owner_id
  left join public.business_requests r on r.user_id = b.owner_id
  left join public.user_presence p on p.user_id = b.owner_id
  order by b.created_at desc;
end;
$$;

revoke all on function public.admin_create_business(text, uuid), public.admin_set_business_owner(uuid, uuid),
  public.admin_add_member(uuid, uuid, numeric, uuid), public.admin_user_employers(uuid), public.admin_note_user_created(uuid),
  public.admin_delete_business(uuid), public.admin_businesses() from public, anon;
grant execute on function public.admin_create_business(text, uuid), public.admin_set_business_owner(uuid, uuid),
  public.admin_add_member(uuid, uuid, numeric, uuid), public.admin_user_employers(uuid), public.admin_note_user_created(uuid),
  public.admin_delete_business(uuid), public.admin_businesses() to authenticated;
