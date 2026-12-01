-- Phase 11: overtime / Shabbat rules per employee (override of the business default),
-- bank details the employee chooses to share with their employers (for payroll), and a new join code on demand.
-- Run once after manager-phase10.sql. Safe to run again.

-- null = follow the business rules.
alter table public.business_members add column if not exists pay_rules jsonb;
-- {"holder","bank","branch","account"} — set only by the employee, null when not shared.
alter table public.business_members add column if not exists bank jsonb;

-- Effective rules of a member: their own, else the business default.
create or replace function public.tc_member_pay_rules(b uuid, u uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select pay_rules from public.business_members where business_id = b and user_id = u),
    (select pay_rules from public.businesses where id = b)
  );
$$;

-- A managed employer always carries the effective rules.
create or replace function public.tc_employer_rates_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare eff jsonb;
begin
  if current_setting('tc.manager_action', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and old.rates_locked and new.business_id is not null then
    new.rates := old.rates;
    new.rates_locked := true;
  elsif tg_op = 'INSERT' then
    new.rates_locked := false;
  end if;
  if new.business_id is not null then
    eff := public.tc_member_pay_rules(new.business_id, new.user_id);
    if eff is not null then new.pay_rules := eff; end if;
  end if;
  return new;
end;
$$;

-- Business default: applies to every member without their own rules.
create or replace function public.set_business_pay_rules(p_business uuid, p_rules jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare now_ms bigint := public.tc_now_ms();
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  update public.businesses set pay_rules = p_rules where id = p_business;
  perform set_config('tc.manager_action', 'on', true);
  update public.employers e set pay_rules = p_rules, updated_at = greatest(e.updated_at + 1, now_ms)
  where e.business_id = p_business
    and not exists (select 1 from public.business_members m
                    where m.business_id = p_business and m.user_id = e.user_id and m.pay_rules is not null);
end;
$$;

-- One employee: p_rules = null → back to the business default.
create or replace function public.set_member_pay_rules(p_business uuid, p_user uuid, p_rules jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare now_ms bigint := public.tc_now_ms();
begin
  if not public.tc_owns_business(p_business) then raise exception 'not the owner'; end if;
  update public.business_members set pay_rules = p_rules where business_id = p_business and user_id = p_user;
  perform set_config('tc.manager_action', 'on', true);
  update public.employers set pay_rules = public.tc_member_pay_rules(p_business, p_user),
    updated_at = greatest(updated_at + 1, now_ms)
  where business_id = p_business and user_id = p_user;
end;
$$;

-- The employee shares (or stops sharing) bank details with all their businesses.
create or replace function public.update_my_bank(p_bank jsonb)
returns void language sql security definer set search_path = '' as $$
  update public.business_members set bank = p_bank where user_id = (select auth.uid());
$$;

-- Joining keeps the bank details already shared elsewhere.
create or replace function public.tc_member_bank_on_join()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.bank is null then
    new.bank := (select bank from public.business_members
                 where user_id = new.user_id and bank is not null and business_id <> new.business_id limit 1);
  end if;
  return new;
end;
$$;
drop trigger if exists business_members_bank on public.business_members;
create trigger business_members_bank before insert on public.business_members
  for each row execute function public.tc_member_bank_on_join();

revoke all on function public.set_member_pay_rules(uuid, uuid, jsonb), public.update_my_bank(jsonb),
  public.tc_member_pay_rules(uuid, uuid) from public, anon;
grant execute on function public.set_member_pay_rules(uuid, uuid, jsonb), public.update_my_bank(jsonb) to authenticated;

-- A new join code (e.g. the old one leaked). Members who already joined stay; the old code stops working.
create or replace function public.regenerate_join_code(p_business uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if not (public.tc_owns_business(p_business) or public.tc_is_admin()) then raise exception 'not the owner'; end if;
  loop
    code := upper(substr(md5(random()::text), 1, 3)) || '-' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from public.businesses where join_code = code);
  end loop;
  update public.businesses set join_code = code where id = p_business;
  if public.tc_is_admin() and not public.tc_owns_business(p_business) then
    perform public.tc_audit('regenerate_join_code', (select name from public.businesses where id = p_business), '');
  end if;
  return code;
end;
$$;
revoke all on function public.regenerate_join_code(uuid) from public, anon;
grant execute on function public.regenerate_join_code(uuid) to authenticated;
