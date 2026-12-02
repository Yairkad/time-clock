-- Phase 12: announcements as phone notifications (Android background check, no Firebase),
-- and dismissed announcements synced across the user's devices.
-- Run once after manager-phase11.sql. Safe to run again.

-- Per user: a secret for the background check, and which announcements they dismissed
-- (keys "a:<id>" for system messages, "b:<id>" for business messages).
create table if not exists public.user_notify (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  token      text not null default md5(random()::text || clock_timestamp()::text || random()::text),
  read_keys  text[] not null default '{}'
);
alter table public.user_notify enable row level security;
drop policy if exists "own notify row" on public.user_notify;
create policy "own notify row" on public.user_notify for select to authenticated using (user_id = (select auth.uid()));
grant select on public.user_notify to authenticated;
revoke all on public.user_notify from anon;

-- My background-check secret (created on first use).
create or replace function public.my_notify_token() returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  insert into public.user_notify (user_id) values ((select auth.uid())) on conflict do nothing;
  select token into t from public.user_notify where user_id = (select auth.uid());
  return t;
end;
$$;

-- Dismissed announcements, kept for every device.
create or replace function public.mark_announcements_read(p_keys text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  insert into public.user_notify (user_id) values ((select auth.uid())) on conflict do nothing;
  update public.user_notify
  set read_keys = (select coalesce(array_agg(distinct k), '{}') from unnest(read_keys || coalesce(p_keys, '{}')) k)
  where user_id = (select auth.uid());
end;
$$;

-- Announcements visible to a user (system messages + their businesses), newest first.
create or replace function public.tc_user_announcements(u uuid)
returns table (key text, title text, message text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select 'a:' || a.id, 'הודעת מערכת', a.message, a.created_at
  from public.app_announcements a
  where a.audience = 'all' or exists (select 1 from public.businesses b where b.owner_id = u)
  union all
  select 'b:' || n.id, bz.name, n.message, n.created_at
  from public.business_announcements n
  join public.businesses bz on bz.id = n.business_id
  join public.business_members m on m.business_id = n.business_id and m.user_id = u and m.status = 'active'
  order by 4 desc
  limit 50;
$$;

-- For the background check (called with the anon key + the user's secret): new, not dismissed.
create or replace function public.user_new_announcements(p_user uuid, p_token text, p_since timestamptz)
returns table (key text, title text, message text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.key, x.title, x.message, x.created_at
  from public.user_notify un, public.tc_user_announcements(un.user_id) x
  where un.user_id = p_user and un.token = p_token
    and x.created_at > coalesce(p_since, now() - interval '1 day')
    and not (x.key = any (un.read_keys))
  order by x.created_at
  limit 5;
$$;

revoke all on function public.my_notify_token(), public.mark_announcements_read(text[]), public.tc_user_announcements(uuid) from public, anon;
grant execute on function public.my_notify_token(), public.mark_announcements_read(text[]) to authenticated;
revoke all on function public.user_new_announcements(uuid, text, timestamptz) from public;
grant execute on function public.user_new_announcements(uuid, text, timestamptz) to anon, authenticated;
