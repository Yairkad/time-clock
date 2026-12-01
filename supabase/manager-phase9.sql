-- Business manager: delete their own business (employees keep their hours as a personal employer).
-- Renaming already works through the "owner renames business" policy.
-- Run once after manager-phase8.sql. Safe to run again.

create or replace function public.owner_delete_business(p_business uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  bname text;
begin
  select name into bname from public.businesses
  where id = p_business and owner_id = (select auth.uid()) and suspended_at is null;
  if bname is null then raise exception 'not the owner'; end if;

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
  delete from public.business_requests where user_id = (select auth.uid());
  perform public.tc_audit('owner_delete_business', bname, coalesce(public.tc_username((select auth.uid())), ''));
end;
$$;
revoke all on function public.owner_delete_business(uuid) from public, anon;
grant execute on function public.owner_delete_business(uuid) to authenticated;
