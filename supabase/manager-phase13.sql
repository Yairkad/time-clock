-- Phase 13: system messages to a chosen audience — everyone, business managers,
-- the employees of one business (optionally with its manager), or specific users.
-- Run once after manager-phase12.sql. Safe to run again.

alter table public.app_announcements add column if not exists business_id uuid references public.businesses (id) on delete cascade;
alter table public.app_announcements add column if not exists include_owner boolean not null default false;
alter table public.app_announcements add column if not exists user_ids uuid[];

alter table public.app_announcements drop constraint if exists app_announcements_audience_check;
alter table public.app_announcements add constraint app_announcements_audience_check
  check (audience in ('all', 'managers', 'business', 'users'));

-- Who receives a system message.
create or replace function public.tc_app_announcement_for(a public.app_announcements, u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case a.audience
    when 'all' then true
    when 'managers' then exists (select 1 from public.businesses b where b.owner_id = u)
    when 'business' then
      exists (select 1 from public.business_members m where m.business_id = a.business_id and m.user_id = u and m.status = 'active')
      or (a.include_owner and exists (select 1 from public.businesses b where b.id = a.business_id and b.owner_id = u))
    when 'users' then u = any (coalesce(a.user_ids, '{}'))
    else false
  end;
$$;

drop policy if exists "app announcements readable" on public.app_announcements;
create policy "app announcements readable" on public.app_announcements
  for select to authenticated using (public.tc_is_admin() or public.tc_app_announcement_for(app_announcements, (select auth.uid())));

create or replace function public.tc_user_announcements(u uuid)
returns table (key text, title text, message text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select 'a:' || a.id, 'הודעת מערכת', a.message, a.created_at
  from public.app_announcements a
  where public.tc_app_announcement_for(a, u)
  union all
  select 'b:' || n.id, bz.name, n.message, n.created_at
  from public.business_announcements n
  join public.businesses bz on bz.id = n.business_id
  join public.business_members m on m.business_id = n.business_id and m.user_id = u and m.status = 'active'
  order by 4 desc
  limit 50;
$$;

revoke all on function public.tc_app_announcement_for(public.app_announcements, uuid), public.tc_user_announcements(uuid) from public, anon;
grant execute on function public.tc_app_announcement_for(public.app_announcements, uuid) to authenticated;
