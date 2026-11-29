-- System admin: users (list, reset password, block, delete), usage stats, app versions, audit log.
-- Run once after manager-phase6.sql. Safe to run again.

create extension if not exists pgcrypto with schema extensions;

-- Last time each user opened the app, and which version/platform.
create table if not exists public.user_presence (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  last_seen   timestamptz not null default now(),
  app_version text not null default '',
  platform    text not null default ''
);
alter table public.user_presence enable row level security;
revoke all on public.user_presence from anon, authenticated;

create table if not exists public.user_blocks (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  blocked_at timestamptz not null default now()
);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, authenticated;

create table if not exists public.admin_audit (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  admin_id    uuid,
  action      text not null,
  target_name text not null default '',
  details     text not null default ''
);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from anon, authenticated;

create or replace function public.tc_audit(p_action text, p_target text, p_details text default '')
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_audit (admin_id, action, target_name, details)
  values ((select auth.uid()), p_action, coalesce(p_target, ''), coalesce(p_details, ''));
$$;
revoke all on function public.tc_audit(text, text, text) from public, anon, authenticated;

create or replace function public.tc_username(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select split_part(email, '@', 1) from auth.users where id = u;
$$;
revoke all on function public.tc_username(uuid) from public, anon, authenticated;

-- Called by the app when it opens.
create or replace function public.touch_presence(p_version text, p_platform text)
returns void language sql security definer set search_path = '' as $$
  insert into public.user_presence (user_id, last_seen, app_version, platform)
  values ((select auth.uid()), now(), left(coalesce(p_version, ''), 20), left(coalesce(p_platform, ''), 20))
  on conflict (user_id) do update set last_seen = now(), app_version = excluded.app_version, platform = excluded.platform;
$$;
revoke all on function public.touch_presence(text, text) from public, anon;
grant execute on function public.touch_presence(text, text) to authenticated;

-- A blocked user cannot write, even with a token issued before the block.
create or replace function public.tc_is_blocked(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks where user_id = u);
$$;

create or replace function public.tc_sync_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('tc.manager_action', true), '') <> 'on'
     and public.tc_is_blocked(coalesce(new.user_id, (select auth.uid()))) then
    raise exception 'account blocked';
  end if;
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then
      return null; -- stale write: keep the newer server version
    end if;
    new.user_id := old.user_id;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

-- Users ---------------------------------------------------------------------

create or replace function public.admin_users()
returns table (
  id uuid, username text, display_name text, created_at timestamptz, last_sign_in_at timestamptz,
  last_seen timestamptz, app_version text, platform text, blocked boolean, is_admin boolean,
  owned_business text, member_of text, employers integer, entries integer, last_entry timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select u.id, split_part(u.email, '@', 1)::text, coalesce(u.raw_user_meta_data->>'display_name', '')::text,
    u.created_at, u.last_sign_in_at,
    p.last_seen, coalesce(p.app_version, ''), coalesce(p.platform, ''),
    exists (select 1 from public.user_blocks k where k.user_id = u.id),
    exists (select 1 from public.app_admins a where a.user_id = u.id),
    (select b.name from public.businesses b where b.owner_id = u.id limit 1),
    (select string_agg(b.name, ', ') from public.business_members m join public.businesses b on b.id = m.business_id
      where m.user_id = u.id and m.status = 'active'),
    (select count(*)::int from public.employers e where e.user_id = u.id and not e.deleted),
    (select count(*)::int from public.shifts s where s.user_id = u.id and not s.deleted),
    (select max(s.server_updated_at) from public.shifts s where s.user_id = u.id)
  from auth.users u
  left join public.user_presence p on p.user_id = u.id
  order by coalesce(p.last_seen, u.last_sign_in_at, u.created_at) desc nulls last;
end;
$$;

create or replace function public.admin_reset_password(p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'password too short'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
  where id = p_user;
  if not found then raise exception 'user not found'; end if;
  perform public.tc_audit('reset_password', public.tc_username(p_user));
end;
$$;

create or replace function public.admin_set_user_blocked(p_user uuid, p_blocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  if p_user = (select auth.uid()) then raise exception 'cannot block yourself'; end if;
  if p_blocked then
    insert into public.user_blocks (user_id) values (p_user) on conflict do nothing;
    update auth.users set banned_until = now() + interval '100 years' where id = p_user;
    delete from auth.sessions where user_id = p_user;  -- signs them out (refresh tokens cascade)
  else
    delete from public.user_blocks where user_id = p_user;
    update auth.users set banned_until = null where id = p_user;
  end if;
  perform public.tc_audit(case when p_blocked then 'block_user' else 'unblock_user' end, public.tc_username(p_user));
end;
$$;

create or replace function public.admin_delete_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uname text := public.tc_username(p_user); b uuid;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  if p_user = (select auth.uid()) then raise exception 'cannot delete yourself'; end if;
  if uname is null then raise exception 'user not found'; end if;
  -- An owned business is deleted first so its employees keep their hours.
  for b in select id from public.businesses where owner_id = p_user loop
    perform public.admin_delete_business(b);
  end loop;
  delete from auth.users where id = p_user;  -- their employers, entries and memberships cascade
  perform public.tc_audit('delete_user', uname);
end;
$$;

-- Usage stats ----------------------------------------------------------------

create or replace function public.admin_stats()
returns table (
  users integer, active_7d integer, active_30d integer, new_30d integer, blocked integer,
  businesses integer, suspended integer, entries_7d integer, entries_30d integer, working_now integer,
  monthly jsonb, versions jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  with seen as (
    select u.id, greatest(p.last_seen, u.last_sign_in_at,
      (select max(s.server_updated_at) from public.shifts s where s.user_id = u.id)) as at
    from auth.users u left join public.user_presence p on p.user_id = u.id
  ), months as (
    select to_char(date_trunc('month', now()) - make_interval(months => g), 'YYYY-MM') as m
    from generate_series(5, 0, -1) g
  )
  select
    (select count(*)::int from auth.users),
    (select count(*)::int from seen where at > now() - interval '7 days'),
    (select count(*)::int from seen where at > now() - interval '30 days'),
    (select count(*)::int from auth.users where created_at > now() - interval '30 days'),
    (select count(*)::int from public.user_blocks),
    (select count(*)::int from public.businesses),
    (select count(*)::int from public.businesses where suspended_at is not null),
    (select count(*)::int from public.shifts where created_at > (extract(epoch from now() - interval '7 days') * 1000)::bigint and not deleted),
    (select count(*)::int from public.shifts where created_at > (extract(epoch from now() - interval '30 days') * 1000)::bigint and not deleted),
    (select count(distinct user_id)::int from public.shifts where end_ms is null and not deleted),
    (select jsonb_agg(jsonb_build_object(
        'month', mo.m,
        'users', (select count(*) from auth.users where to_char(created_at, 'YYYY-MM') = mo.m),
        'entries', (select count(*) from public.shifts s
                    where not s.deleted and to_char(to_timestamp(s.created_at / 1000.0), 'YYYY-MM') = mo.m)
      ) order by mo.m) from months mo),
    (select coalesce(jsonb_agg(jsonb_build_object('version', v.app_version, 'platform', v.platform, 'users', v.n)
        order by v.n desc), '[]'::jsonb)
     from (select app_version, platform, count(*)::int as n from public.user_presence group by 1, 2) v);
end;
$$;

-- Audit log ------------------------------------------------------------------

create or replace function public.admin_audit_log(p_limit integer default 100)
returns table (at timestamptz, admin_username text, action text, target_name text, details text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select a.at, coalesce(public.tc_username(a.admin_id), ''), a.action, a.target_name, a.details
  from public.admin_audit a order by a.at desc, a.id desc limit least(greatest(p_limit, 1), 500);
end;
$$;

-- Log the existing admin actions.
create or replace function public.decide_business_request(p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.business_requests;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  select * into r from public.business_requests where user_id = p_user;
  if r.user_id is null then raise exception 'request not found'; end if;
  if p_approve then
    perform public.tc_create_business_for(p_user, r.name);
  end if;
  update public.business_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now()
  where user_id = p_user;
  perform public.tc_audit(case when p_approve then 'approve_business' else 'reject_business' end, r.name, r.username);
end;
$$;

create or replace function public.admin_set_business_suspended(p_business uuid, p_suspended boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare bname text;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  update public.businesses
  set suspended_at = case when p_suspended then coalesce(suspended_at, now()) end
  where id = p_business returning name into bname;
  if bname is null then raise exception 'business not found'; end if;
  perform public.tc_audit(case when p_suspended then 'suspend_business' else 'resume_business' end, bname);
end;
$$;

create or replace function public.admin_delete_business(p_business uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  owner uuid;
  bname text;
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  select owner_id, name into owner, bname from public.businesses where id = p_business;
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
  delete from public.business_requests where user_id = owner;  -- the owner may ask again
  perform public.tc_audit('delete_business', bname, public.tc_username(owner));
end;
$$;

-- Business overview: also when the owner last opened the app.
drop function if exists public.admin_businesses();
create function public.admin_businesses()
returns table (
  id uuid, name text, join_code text, created_at timestamptz, suspended_at timestamptz,
  owner_name text, owner_username text, owner_last_seen timestamptz,
  employees integer, working_now integer, pending integer, last_activity timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select b.id, b.name, b.join_code, b.created_at, b.suspended_at,
    coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), r.display_name, '') as owner_name,
    split_part(u.email, '@', 1) as owner_username,
    p.last_seen,
    (select count(*)::int from public.business_members m where m.business_id = b.id and m.status = 'active'),
    (select count(distinct s.user_id)::int from public.shifts s where s.business_id = b.id and s.end_ms is null and not s.deleted),
    (select count(*)::int from public.shifts s where s.business_id = b.id and s.approval = 'pending'),
    (select max(s.server_updated_at) from public.shifts s where s.business_id = b.id)
  from public.businesses b
  join auth.users u on u.id = b.owner_id
  left join public.business_requests r on r.user_id = b.owner_id
  left join public.user_presence p on p.user_id = b.owner_id
  order by b.created_at desc;
end;
$$;

revoke all on function public.admin_users(), public.admin_reset_password(uuid, text), public.admin_set_user_blocked(uuid, boolean),
  public.admin_delete_user(uuid), public.admin_stats(), public.admin_audit_log(integer), public.admin_businesses(),
  public.admin_set_business_suspended(uuid, boolean), public.admin_delete_business(uuid),
  public.decide_business_request(uuid, boolean) from public, anon;
grant execute on function public.admin_users(), public.admin_reset_password(uuid, text), public.admin_set_user_blocked(uuid, boolean),
  public.admin_delete_user(uuid), public.admin_stats(), public.admin_audit_log(integer), public.admin_businesses(),
  public.admin_set_business_suspended(uuid, boolean), public.admin_delete_business(uuid),
  public.decide_business_request(uuid, boolean) to authenticated;
