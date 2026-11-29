-- Manager notifications without Firebase: the Android app checks in the background
-- (~every 15 minutes) how many changes await approval, using a per-business secret
-- that reveals only that number. Run once after manager-phase2.sql. Safe to run again.

create table if not exists public.business_secrets (
  business_id  uuid primary key references public.businesses (id) on delete cascade,
  notify_token text not null default md5(random()::text || clock_timestamp()::text || random()::text)
);
alter table public.business_secrets enable row level security;

drop policy if exists "owner reads business secret" on public.business_secrets;
create policy "owner reads business secret" on public.business_secrets
  for select to authenticated using (public.tc_owns_business(business_id));
grant select on public.business_secrets to authenticated;
revoke all on public.business_secrets from anon;

-- Every business gets a secret (existing and new ones).
insert into public.business_secrets (business_id) select id from public.businesses on conflict do nothing;

create or replace function public.tc_business_secret_on_create()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.business_secrets (business_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists businesses_secret on public.businesses;
create trigger businesses_secret after insert on public.businesses
  for each row execute function public.tc_business_secret_on_create();

-- Pending count for the background check (no login; requires the secret).
create or replace function public.business_pending_count(p_business uuid, p_token text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.business_secrets where business_id = p_business and notify_token = p_token)
    then (select count(*)::int from public.shifts where business_id = p_business and approval = 'pending')
  end;
$$;
revoke all on function public.business_pending_count(uuid, text) from public;
grant execute on function public.business_pending_count(uuid, text) to anon, authenticated;
