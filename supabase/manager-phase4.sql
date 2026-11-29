-- Opening a business requires the system admin's approval.
-- Run once after manager-phase3.sql. Safe to run again.
--
-- IMPORTANT: at the bottom, put YOUR username (the one you sign in with) to make yourself the admin.

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.app_admins enable row level security;
drop policy if exists "admin sees self" on public.app_admins;
create policy "admin sees self" on public.app_admins for select to authenticated using (user_id = (select auth.uid()));
grant select on public.app_admins to authenticated;
revoke all on public.app_admins from anon;

create or replace function public.tc_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins where user_id = (select auth.uid()));
$$;

create table if not exists public.business_requests (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  name         text not null,
  display_name text not null default '',
  username     text not null default '',
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);
alter table public.business_requests enable row level security;
drop policy if exists "requests visible to requester and admin" on public.business_requests;
create policy "requests visible to requester and admin" on public.business_requests
  for select to authenticated using (user_id = (select auth.uid()) or public.tc_is_admin());
grant select on public.business_requests to authenticated;
revoke all on public.business_requests from anon;

-- Creates a business for `owner` (internal).
create or replace function public.tc_create_business_for(owner uuid, p_name text) returns public.businesses
language plpgsql security definer set search_path = '' as $$
declare code text; b public.businesses;
begin
  if exists (select 1 from public.businesses where owner_id = owner) then raise exception 'already owns a business'; end if;
  loop
    code := upper(substr(md5(random()::text), 1, 3)) || '-' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from public.businesses where join_code = code);
  end loop;
  insert into public.businesses (owner_id, name, join_code) values (owner, trim(p_name), code) returning * into b;
  return b;
end;
$$;
revoke all on function public.tc_create_business_for(uuid, text) from public, anon, authenticated;

-- Admin opens a business directly; everyone else must send a request.
create or replace function public.create_business(p_name text) returns public.businesses
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  if not public.tc_is_admin() then raise exception 'approval required'; end if;
  return public.tc_create_business_for((select auth.uid()), p_name);
end;
$$;

create or replace function public.request_business(p_name text, p_display_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare uname text;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.businesses where owner_id = (select auth.uid())) then raise exception 'already owns a business'; end if;
  select split_part(email, '@', 1) into uname from auth.users where id = (select auth.uid());
  insert into public.business_requests (user_id, name, display_name, username)
  values ((select auth.uid()), trim(p_name), coalesce(p_display_name, ''), coalesce(uname, ''))
  on conflict (user_id) do update set name = excluded.name, display_name = excluded.display_name,
    status = 'pending', created_at = now(), decided_at = null;
end;
$$;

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
end;
$$;

revoke all on function public.request_business(text, text), public.decide_business_request(uuid, boolean) from public, anon;
grant execute on function public.request_business(text, text), public.decide_business_request(uuid, boolean) to authenticated;

-- >>> Make yourself the admin: replace YOUR_USERNAME with the username you sign in with. <<<
insert into public.app_admins (user_id)
select id from auth.users where email = lower('YOUR_USERNAME') || '@timeclock.local'
on conflict do nothing;
