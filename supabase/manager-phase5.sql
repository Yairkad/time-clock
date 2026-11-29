-- System admin overview of all businesses (aggregates only — no hours or wages).
-- Run once after manager-phase4.sql. Safe to run again.

create or replace function public.admin_businesses()
returns table (
  id uuid, name text, join_code text, created_at timestamptz,
  owner_name text, owner_username text,
  employees integer, working_now integer, pending integer, last_activity timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tc_is_admin() then raise exception 'not allowed'; end if;
  return query
  select b.id, b.name, b.join_code, b.created_at,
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
revoke all on function public.admin_businesses() from public, anon;
grant execute on function public.admin_businesses() to authenticated;
