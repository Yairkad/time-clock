-- Phase 14: password recovery (usernames have no real email, so no reset link).
--  1. A personal recovery code: created in the profile, shown once, stored hashed.
--     On the sign-in screen: username + code + new password → new password (code is used up).
--  2. A business manager resets the password of an employee of their business.
-- Run once after manager-phase13.sql. Safe to run again.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.recovery_codes (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  code_hash  text not null,
  created_at timestamptz not null default now(),
  failed     integer not null default 0,
  failed_at  timestamptz
);
alter table public.recovery_codes enable row level security;
revoke all on public.recovery_codes from anon, authenticated;

-- Creates (or replaces) my recovery code. The client generates it and shows it once.
create or replace function public.set_my_recovery_code(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  if length(v) < 12 then raise exception 'code too short'; end if;
  insert into public.recovery_codes (user_id, code_hash)
  values ((select auth.uid()), extensions.crypt(v, extensions.gen_salt('bf')))
  on conflict (user_id) do update set code_hash = excluded.code_hash, created_at = now(), failed = 0, failed_at = null;
end;
$$;

create or replace function public.has_recovery_code()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select created_at from public.recovery_codes where user_id = (select auth.uid());
$$;

-- Signed out: username (as its auth email) + code + new password.
-- 5 wrong codes lock the code for an hour. A used code is deleted.
create or replace function public.recover_password(p_email text, p_code text, p_password text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  u uuid;
  r public.recovery_codes;
begin
  if length(coalesce(p_password, '')) < 6 then raise exception 'password too short'; end if;
  select id into u from auth.users where email = lower(trim(p_email));
  if u is not null then select * into r from public.recovery_codes where user_id = u; end if;
  if r.user_id is null then raise exception 'invalid recovery'; end if;
  if r.failed >= 5 and r.failed_at > now() - interval '1 hour' then raise exception 'too many attempts'; end if;
  if r.code_hash <> extensions.crypt(v, r.code_hash) then
    update public.recovery_codes
    set failed = case when failed_at < now() - interval '1 hour' then 1 else failed + 1 end, failed_at = now()
    where user_id = u;
    raise exception 'invalid recovery';
  end if;
  if exists (select 1 from public.user_blocks where user_id = u) then raise exception 'account blocked'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = u;
  delete from public.recovery_codes where user_id = u;
  delete from auth.sessions where user_id = u;  -- sign out other devices
end;
$$;

-- The manager resets the password of an active employee of their business.
create or replace function public.manager_reset_password(p_business uuid, p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  if p_user = (select auth.uid()) then raise exception 'cannot reset yourself'; end if;
  if not exists (select 1 from public.business_members where business_id = p_business and user_id = p_user and status = 'active') then
    raise exception 'not a member';
  end if;
  -- An employee who is also a manager or a system admin recovers by themselves.
  if exists (select 1 from public.app_admins where user_id = p_user)
     or exists (select 1 from public.businesses where owner_id = p_user) then
    raise exception 'cannot reset this user';
  end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'password too short'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user;
  perform public.tc_audit('manager_reset_password', public.tc_username(p_user));
end;
$$;

revoke all on function public.set_my_recovery_code(text), public.has_recovery_code(),
  public.recover_password(text, text, text), public.manager_reset_password(uuid, uuid, text) from public;
grant execute on function public.set_my_recovery_code(text), public.has_recovery_code(),
  public.manager_reset_password(uuid, uuid, text) to authenticated;
grant execute on function public.recover_password(text, text, text) to anon, authenticated;
