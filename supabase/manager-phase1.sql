-- Manager mode, phase 1: businesses, members, join codes, manager read access.
-- Run once in the Supabase SQL Editor (after schema.sql). Safe to run again.

create table if not exists public.businesses (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  join_code  text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.business_members (
  business_id  uuid not null references public.businesses (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  display_name text not null default '',
  nickname     text not null default '',
  status       text not null default 'active' check (status in ('active', 'left')),
  keep_history boolean not null default true,
  joined_at    timestamptz not null default now(),
  left_at      timestamptz,
  primary key (business_id, user_id)
);
create index if not exists business_members_user_idx on public.business_members (user_id);

alter table public.employers add column if not exists business_id uuid references public.businesses (id) on delete set null;
alter table public.shifts add column if not exists business_id uuid references public.businesses (id) on delete set null;
create index if not exists shifts_business_idx on public.shifts (business_id) where business_id is not null;
create index if not exists employers_business_idx on public.employers (business_id) where business_id is not null;

-- Helpers (security definer so policies can use them without recursion).
create or replace function public.tc_owns_business(b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.businesses where id = b and owner_id = (select auth.uid()));
$$;

-- Owner may see a member's data while they are active, or after leaving if they chose to keep history.
create or replace function public.tc_owner_can_see(b uuid, member uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.businesses bz
    join public.business_members m on m.business_id = bz.id and m.user_id = member
    where bz.id = b and bz.owner_id = (select auth.uid()) and (m.status = 'active' or m.keep_history)
  );
$$;

-- An employer row may be linked only to a business the user actively belongs to.
-- A link the user is not entitled to (e.g. a stale device after leaving) is dropped, not rejected,
-- so syncing never fails because of it.
create or replace function public.tc_check_employer_business()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.business_id is not null and not exists (
    select 1 from public.business_members
    where business_id = new.business_id and user_id = new.user_id and status = 'active'
  ) then
    new.business_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists employers_business_check on public.employers;
create trigger employers_business_check before insert or update on public.employers
  for each row execute function public.tc_check_employer_business();

-- A shift inherits business_id from its employer when created (clients cannot set it).
-- Later updates keep the stored value, so history stays with the business after leaving.
create or replace function public.tc_shift_business()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('tc.allow_business_change', true) = 'on' then
    return new;
  elsif tg_op = 'INSERT' or new.employer_id is distinct from old.employer_id then
    new.business_id := (select business_id from public.employers where id = new.employer_id);
  else
    new.business_id := old.business_id;
  end if;
  return new;
end;
$$;
drop trigger if exists shifts_business_from_employer on public.shifts;
create trigger shifts_business_from_employer before insert or update on public.shifts
  for each row execute function public.tc_shift_business();

-- Keep shifts in sync when an employer is linked/unlinked.
create or replace function public.tc_employer_business_propagate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Linking an existing employer brings its past shifts along. Unlinking is handled by leave_business.
  if new.business_id is not null and new.business_id is distinct from old.business_id then
    perform set_config('tc.allow_business_change', 'on', true);
    update public.shifts set business_id = new.business_id where employer_id = new.id;
    perform set_config('tc.allow_business_change', 'off', true);
  end if;
  return new;
end;
$$;
drop trigger if exists employers_business_propagate on public.employers;
create trigger employers_business_propagate after update on public.employers
  for each row execute function public.tc_employer_business_propagate();

-- RLS
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;

drop policy if exists "business visible to owner and members" on public.businesses;
create policy "business visible to owner and members" on public.businesses
  for select to authenticated
  using (owner_id = (select auth.uid())
         or exists (select 1 from public.business_members m where m.business_id = id and m.user_id = (select auth.uid())));

drop policy if exists "owner renames business" on public.businesses;
create policy "owner renames business" on public.businesses
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists "members visible to self and owner" on public.business_members;
create policy "members visible to self and owner" on public.business_members
  for select to authenticated
  using (user_id = (select auth.uid()) or public.tc_owns_business(business_id));

-- Owner reads linked employers/shifts of their members (in addition to "own" policies).
drop policy if exists "owner reads business employers" on public.employers;
create policy "owner reads business employers" on public.employers
  for select to authenticated
  using (business_id is not null and public.tc_owner_can_see(business_id, user_id));

drop policy if exists "owner reads business shifts" on public.shifts;
create policy "owner reads business shifts" on public.shifts
  for select to authenticated
  using (business_id is not null and public.tc_owner_can_see(business_id, user_id));

grant select, update on public.businesses to authenticated;
grant select on public.business_members to authenticated;
revoke all on public.businesses, public.business_members from anon;

-- RPCs ---------------------------------------------------------------------

create or replace function public.create_business(p_name text)
returns public.businesses language plpgsql security definer set search_path = '' as $$
declare
  code text;
  b public.businesses;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.businesses where owner_id = (select auth.uid())) then
    raise exception 'already owns a business';
  end if;
  loop
    code := upper(substr(md5(random()::text), 1, 3)) || '-' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from public.businesses where join_code = code);
  end loop;
  insert into public.businesses (owner_id, name, join_code)
  values ((select auth.uid()), trim(p_name), code) returning * into b;
  return b;
end;
$$;

create or replace function public.join_business(p_code text, p_display_name text)
returns table (id uuid, name text) language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  select * into b from public.businesses where join_code = upper(trim(p_code));
  if b.id is null then raise exception 'invalid code'; end if;
  if b.owner_id = (select auth.uid()) then raise exception 'owner cannot join own business'; end if;
  insert into public.business_members (business_id, user_id, display_name)
  values (b.id, (select auth.uid()), coalesce(p_display_name, ''))
  on conflict (business_id, user_id)
  do update set status = 'active', left_at = null, keep_history = true, display_name = excluded.display_name;
  return query select b.id, b.name;
end;
$$;

create or replace function public.leave_business(p_business uuid, p_keep_history boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  update public.business_members
  set status = 'left', left_at = now(), keep_history = p_keep_history
  where business_id = p_business and user_id = (select auth.uid());
  -- Unlink the employer; bump updated_at so every device of the employee picks the change up.
  update public.employers set business_id = null, updated_at = greatest(updated_at, now_ms)
  where business_id = p_business and user_id = (select auth.uid());
  -- Without "keep history" the owner loses access to past hours as well.
  if not p_keep_history then
    perform set_config('tc.allow_business_change', 'on', true);
    update public.shifts set business_id = null
    where business_id = p_business and user_id = (select auth.uid());
  end if;
end;
$$;

create or replace function public.set_member_nickname(p_business uuid, p_user uuid, p_nickname text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  update public.business_members set nickname = coalesce(trim(p_nickname), '')
  where business_id = p_business and user_id = p_user;
end;
$$;

create or replace function public.update_my_display_name(p_name text)
returns void language sql security definer set search_path = '' as $$
  update public.business_members set display_name = coalesce(trim(p_name), '') where user_id = (select auth.uid());
$$;

revoke all on function public.create_business(text), public.join_business(text, text), public.leave_business(uuid, boolean),
  public.set_member_nickname(uuid, uuid, text), public.update_my_display_name(text) from public, anon;
grant execute on function public.create_business(text), public.join_business(text, text), public.leave_business(uuid, boolean),
  public.set_member_nickname(uuid, uuid, text), public.update_my_display_name(text) to authenticated;

-- Realtime for the team screen.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'business_members') then
    alter publication supabase_realtime add table public.business_members;
  end if;
end $$;
